// ===================== CONFIGURACIÓN =====================
// Clave de navegador limitada al dominio del sitio y a YouTube Data API v3.
var YT_API_KEY = typeof CONFIG !== 'undefined' ? CONFIG.YT_API_KEY : '';

var musicaSeleccionada = null;
var musicaPausada      = false;
var ytPlayer           = null;
var ytReady            = false;
var ytApiLoading       = false;
var entrenamientoActivo = false;
var colaMusica         = [];
var colaIndex          = 0;
var volumenActual      = 70;
var cargandoCancion    = false;  // evita que el evento "fin de canción" se dispare al cambiar de video
var duracionEsperada   = 0;
var progresoActual     = 0;
var progresoDuracion   = 0;
var progresoInterval   = null;
var recuperacionInterval = null;
var ultimaPosicionMusica = 0;
var momentoSinAvance = 0;
var recuperacionEnCurso = false;

function videoTerminado() {
    // Un anuncio puede emitir estados del reproductor. Solo avanzar cuando
    // el progreso corresponde a la duración del video elegido.
    return !musicaPausada && !cargandoCancion && duracionEsperada > 0 &&
        Math.abs(progresoDuracion - duracionEsperada) <= 2 &&
        progresoActual >= duracionEsperada - 0.5;
}

function actualizarProgreso() {
    if (!ytReady || !ytPlayer) return;
    progresoActual = ytPlayer.getCurrentTime() || 0;
    progresoDuracion = ytPlayer.getDuration() || 0;
}

function comprobarFinal() {
    actualizarProgreso();
    if (musicaSeleccionada && videoTerminado()) siguienteCancion();
}

function crearReproductor() {
    if (ytPlayer || !musicaSeleccionada || !window.YT || !YT.Player) return;
    var videoInicial = musicaSeleccionada.id;
    ytPlayer = new YT.Player('yt-embed', {
        width: '100%', height: '100%', videoId: videoInicial,
        playerVars: { autoplay: 0, mute: 1, playsinline: 1, controls: 1,
            rel: 0, origin: location.origin },
        events: {
            onReady: function() {
                ytReady = true;
                ytPlayer.setVolume(volumenActual);
                if (musicaSeleccionada) ytPlayer.cueVideoById(musicaSeleccionada.id);
                if (entrenamientoActivo) {
                    document.getElementById('music-bar-estado').textContent = 'Reproductor listo. Pulsa ACTIVAR en el control del TV.';
                }
            },
            onStateChange: function(event) {
                if (event.data === YT.PlayerState.ENDED) {
                    comprobarFinal();
                    if (entrenamientoActivo && !musicaPausada && !videoTerminado()) {
                        setTimeout(function() {
                            if (entrenamientoActivo && musicaSeleccionada && !musicaPausada &&
                                ytReady && ytPlayer.getPlayerState() === YT.PlayerState.ENDED) siguienteCancion();
                        }, 1200);
                    }
                }
                if ((event.data === YT.PlayerState.PAUSED || event.data === YT.PlayerState.CUED) &&
                    entrenamientoActivo && !musicaPausada && !cargandoCancion) {
                    setTimeout(function() {
                        if (entrenamientoActivo && musicaSeleccionada && !musicaPausada && ytReady) {
                            var estado = ytPlayer.getPlayerState();
                            if (estado === YT.PlayerState.PAUSED || estado === YT.PlayerState.CUED) {
                                reanudarMusica();
                            }
                        }
                    }, 1000);
                }
            },
            onError: function() {
                if (entrenamientoActivo && !musicaPausada) {
                    setTimeout(function() { if (entrenamientoActivo && !musicaPausada) siguienteCancion(); }, 1500);
                }
            }
        }
    });
}

function prepararReproductor() {
    if (!musicaSeleccionada) return;
    if (ytReady && ytPlayer) {
        ytPlayer.cueVideoById(musicaSeleccionada.id);
        return;
    }
    if (ytApiLoading) return;
    ytApiLoading = true;
    window.onYouTubeIframeAPIReady = crearReproductor;
    var apiScript = document.createElement('script');
    apiScript.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(apiScript);
}

function reanudarMusica() {
    if (!ytReady || !ytPlayer || !musicaSeleccionada || musicaPausada) return;
    ytPlayer.setVolume(volumenActual);
    ytPlayer.unMute();
    ytPlayer.playVideo();
}

// ===================== ANTI-PAUSA PARA TVs =====================
var watchdogInterval = null;
var wakeLock         = null;

// Si la TV pausa el video por su cuenta, reanudarlo sin reiniciar uno terminado.
function iniciarWatchdogMusica() {
    if (watchdogInterval) return;
    watchdogInterval = setInterval(function() {
        if (!musicaSeleccionada || musicaPausada || cargandoCancion) return;
        if (!ytReady || !ytPlayer || recuperacionEnCurso) return;
        var estado = ytPlayer.getPlayerState();
        var posicion = ytPlayer.getCurrentTime() || 0;
        if (estado === YT.PlayerState.PLAYING) {
            if (posicion > ultimaPosicionMusica + 0.5) {
                ultimaPosicionMusica = posicion;
                momentoSinAvance = Date.now();
            }
            return;
        }
        if (estado === YT.PlayerState.PAUSED || estado === YT.PlayerState.CUED ||
            estado === YT.PlayerState.UNSTARTED) {
            recuperacionEnCurso = true;
            reanudarMusica();
            setTimeout(function() { recuperacionEnCurso = false; }, 4000);
        } else if (estado === YT.PlayerState.BUFFERING) {
            if (!momentoSinAvance) momentoSinAvance = Date.now();
            if (Date.now() - momentoSinAvance > 45000) {
                momentoSinAvance = Date.now();
                ytPlayer.loadVideoById(musicaSeleccionada.id, posicion);
                setTimeout(reanudarMusica, 1200);
            }
        }
    }, 15000);
}

// Wake Lock impide que la TV entre en modo ahorro de energía mientras la app está abierta
function pedirWakeLock() {
    try {
        if ('wakeLock' in navigator) {
            navigator.wakeLock.request('screen').then(function(lock) {
                wakeLock = lock;
                lock.addEventListener('release', function() { wakeLock = null; });
            }).catch(function() {});
        }
    } catch(e) {}
}

// Cuando la página vuelve a estar visible, reanudar música y re-pedir wake lock
function escucharVisibilidad() {
    document.addEventListener('visibilitychange', function() {
        if (document.hidden) return;
        if (musicaSeleccionada && !musicaPausada) {
            setTimeout(function() {
                if (ytReady && ytPlayer && ytPlayer.getPlayerState() !== YT.PlayerState.PLAYING) {
                    reanudarMusica();
                }
            }, 500);
        }
        if (!wakeLock) pedirWakeLock();
    });
}

// La duración de la API sirve para distinguir el video elegido de un anuncio.
function programarAvance(videoId) {
    duracionEsperada = 0;
    progresoActual = 0;
    progresoDuracion = 0;
    clearInterval(progresoInterval);
    if (!YT_API_KEY) return;
    fetch('https://www.googleapis.com/youtube/v3/videos?id=' + videoId + '&part=contentDetails&key=' + YT_API_KEY)
        .then(function(r) { return r.json(); })
        .then(function(data) {
            if (!data.items || !data.items.length || !musicaSeleccionada ||
                musicaSeleccionada.id !== videoId) return;
            var dur   = data.items[0].contentDetails.duration;
            var match = dur.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
            if (!match) return;
            var segs  = (parseInt(match[1] || 0) * 3600)
                      + (parseInt(match[2] || 0) * 60)
                      + parseInt(match[3] || 0);
            duracionEsperada = segs;
            progresoInterval = setInterval(function() {
                if (musicaSeleccionada && musicaSeleccionada.id === videoId) comprobarFinal();
            }, 500);
        })
        .catch(function() {});
}

// ===================== BÚSQUEDA =====================
async function buscarMusica() {
    var query = document.getElementById('music-search').value.trim();
    if (!query) return;

    var estado     = document.getElementById('search-estado');
    var resultados = document.getElementById('search-resultados');

    if (!YT_API_KEY || YT_API_KEY === 'COLOCA_TU_API_KEY_AQUI') {
        estado.textContent = 'La búsqueda de música no está configurada.';
        return;
    }

    estado.textContent   = 'Buscando...';
    resultados.innerHTML = '';

    try {
        var baseUrl = 'https://www.googleapis.com/youtube/v3/search?part=snippet&q='
                + encodeURIComponent(query)
                + '&maxResults=20&type=video&videoEmbeddable=true&key=' + YT_API_KEY;

        var res1  = await fetch(baseUrl);
        var data1 = await res1.json();

        if (data1.error) {
            estado.textContent = '⚠️ ' + data1.error.message;
            return;
        }

        var todosItems = data1.items || [];

        estado.textContent = todosItems.length + ' videos encontrados';

        colaMusica = todosItems
            .filter(function(i) { return i.id.kind === 'youtube#video'; })
            .map(function(i) {
                return {
                    id:     i.id.videoId,
                    tipo:   'video',
                    titulo: i.snippet.title
                };
            });
        colaIndex = 0;
        mostrarResultados(todosItems);

    } catch(e) {
        estado.textContent = '⚠️ Sin conexión';
    }
}

function mostrarResultados(items) {
    var container = document.getElementById('search-resultados');
    container.innerHTML = '';

    items.forEach(function(item) {
        var esPlaylist = item.id.kind === 'youtube#playlist';
        var id         = esPlaylist ? item.id.playlistId : item.id.videoId;
        var titulo     = item.snippet.title;
        var canal      = item.snippet.channelTitle;

        var card = document.createElement('div');
        card.className = 'resultado-card';
        var infoEl = document.createElement('div');
        infoEl.className = 'resultado-info';
        [['resultado-tipo', esPlaylist ? '📋 PLAYLIST' : '🎵 VIDEO'],
         ['resultado-titulo', titulo], ['resultado-canal', canal]].forEach(function(par) {
            var span = document.createElement('span');
            span.className = par[0];
            span.textContent = par[1];
            infoEl.appendChild(span);
        });
        var marca = document.createElement('span');
        marca.className = 'resultado-sel-mark';
        marca.textContent = '✓';
        card.appendChild(infoEl);
        card.appendChild(marca);

        card.onclick = (function(info, el) {
            return function() { seleccionarMusica(info, el); };
        })({ id: id, tipo: esPlaylist ? 'playlist' : 'video', titulo: titulo }, card);

        container.appendChild(card);
    });
}

function seleccionarMusica(info, el) {
    musicaSeleccionada = info;

    // Sincronizar colaIndex con la canción elegida
    for (var i = 0; i < colaMusica.length; i++) {
        if (colaMusica[i].id === info.id) { colaIndex = i; break; }
    }

    document.querySelectorAll('.resultado-card').forEach(function(c) {
        c.classList.remove('seleccionado');
    });
    if (el) el.classList.add('seleccionado');

    document.getElementById('musica-seleccionada').style.display = 'flex';
    document.getElementById('sin-musica-msg').style.display       = 'none';
    document.getElementById('musica-sel-titulo').textContent      = info.titulo;
    document.getElementById('yt-player').style.display             = 'block';
    prepararReproductor();
}

// ===================== REPRODUCCIÓN =====================
function ytCmd(func, args) {
    if (ytReady && ytPlayer && typeof ytPlayer[func] === 'function') {
        ytPlayer[func].apply(ytPlayer, args || []);
    }
}

function activarMusica() {
    if (!musicaSeleccionada) return;
    if (!ytReady || !ytPlayer) {
        document.getElementById('music-bar-estado').textContent = 'Preparando reproductor…';
        prepararReproductor();
        return;
    }
    musicaPausada = false;
    reproducir();
    document.getElementById('btn-activar-musica').style.display = 'none';
    document.getElementById('btn-ant-cancion').style.display    = 'inline-flex';
    document.getElementById('btn-music-toggle').style.display   = 'inline-flex';
    document.getElementById('btn-sig-cancion').style.display    = 'inline-flex';
    document.getElementById('btn-music-toggle').textContent     = '⏸';
}

function reproducir() {
    if (!musicaSeleccionada) return;
    volumenActual = parseInt(document.getElementById('music-volume-timer').value);
    if (!ytReady || !ytPlayer) {
        prepararReproductor();
        return;
    }
    pedirWakeLock();
    escucharVisibilidad();
    iniciarWatchdogMusica();
    document.getElementById('yt-player').style.display = 'block';

    // autoplay=1 + mute=1 → siempre permitido en Chrome, Brave y TVs
    var videoId = musicaSeleccionada.id;
    cargandoCancion = true;
    progresoActual = 0;
    progresoDuracion = 0;
    ytPlayer.loadVideoById(videoId);
    setTimeout(function() {
        if (musicaSeleccionada && musicaSeleccionada.id === videoId) cargandoCancion = false;
    }, 3000);

    // Consultar la duración del video para validar los eventos del reproductor.
    programarAvance(videoId);

    // Desmutar cuando el video ya esté corriendo
    ytPlayer.setVolume(volumenActual);
    ytPlayer.unMute();
    ytPlayer.playVideo();

    musicaPausada = false;
    document.getElementById('music-bar-titulo').textContent = musicaSeleccionada.titulo;
}

function toggleMusica() {
    if (!musicaSeleccionada) return;
    if (musicaPausada) {
        musicaPausada = false;
        reanudarMusica();
        document.getElementById('btn-music-toggle').textContent = '⏸';
    } else {
        ytCmd('pauseVideo');
        musicaPausada = true;
        document.getElementById('btn-music-toggle').textContent = '▶';
    }
}

function anteriorCancion() {
    if (colaMusica.length === 0) return;
    colaIndex = (colaIndex - 1 + colaMusica.length) % colaMusica.length;
    musicaSeleccionada = colaMusica[colaIndex];
    reproducir();
    musicaPausada = false;
    document.getElementById('btn-music-toggle').textContent = '⏸';
}

function siguienteCancion() {
    if (!musicaSeleccionada || colaMusica.length === 0) return;
    colaIndex = (colaIndex + 1) % colaMusica.length;
    musicaSeleccionada = colaMusica[colaIndex];
    reproducir();
    musicaPausada = false;
    document.getElementById('btn-music-toggle').textContent = '⏸';
}

function cambiarVolumen(val) {
    volumenActual = parseInt(val);
    ytCmd('setVolume', [volumenActual]);
}

// ===================== RELOJ =====================
function actualizarReloj() {
    var ahora   = new Date();
    var opciones = { timeZone: 'America/Caracas', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true };

    var elHora = document.getElementById('hora-actual');
    if (elHora) {
        var cadena = ahora.toLocaleTimeString('es-VE', opciones).replace(/\./g, '').toUpperCase();
        var partes = cadena.split(' ');
        elHora.innerHTML = partes[0] + '<span class="sufijo">' + partes[1] + '</span>';
    }

    var elHoraTimer = document.getElementById('hora-timer');
    if (elHoraTimer) {
        var mini = ahora.toLocaleTimeString('es-VE', {
            timeZone: 'America/Caracas', hour: '2-digit', minute: '2-digit', hour12: true
        }).replace(/\./g, '').toUpperCase();
        elHoraTimer.textContent = mini;
    }
}
setInterval(actualizarReloj, 1000);
actualizarReloj();

// ===================== MODOS PRESET =====================
var MODOS = {
    clase1: { work: 6,  rest: 1, rounds: 6 },
    clase2: { work: 8,  rest: 2, rounds: 8 },
    comp:   { work: 10, rest: 0, rounds: 1 }
};

function aplicarModo(modo) {
    var cfg = MODOS[modo];
    document.getElementById('inWork').value   = cfg.work;
    document.getElementById('inRest').value   = cfg.rest;
    document.getElementById('inRounds').value = cfg.rounds;
    document.querySelectorAll('.modo-btn').forEach(function(b) { b.classList.remove('activo'); });
    document.getElementById('modo-' + modo).classList.add('activo');
}

// ===================== NAVEGACIÓN =====================
function mostrarConfiguracion() {
    document.getElementById('pantalla-inicio').style.display = 'none';
    document.getElementById('panel-config').style.display    = 'flex';
    aplicarModo('clase1');
}

// ===================== TIMER =====================
var interval;
var timeSecs;
var countdownDeadline = 0;
var pauseStart = 0;
var roundActual   = 1;
var roundTotal;
var isPaused      = false;
var workTimeFijo, restTimeFijo;
var esFaseTrabajo = true;

// Web Audio API — genera los sonidos con osciladores, sin depender de archivos mp3
var audioCtx = null;

function getAudioCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
}

function playSound(nombre) {
    var ctx = getAudioCtx();
    var now = ctx.currentTime;

    if (nombre === 'alarma') {
        // Campana de ring de boxeo: 4 golpes metálicos con armónicos
        // Cada golpe usa 3 osciladores desafinados para lograr el timbre metálico
        var parciales = [
            { freq: 820,  gain: 1.0,  decay: 1.6 },
            { freq: 1640, gain: 0.5,  decay: 1.1 },
            { freq: 2257, gain: 0.25, decay: 0.7 }
        ];
        var golpeGap = 0.9; // segundos entre cada golpe

        for (var g = 0; g < 4; g++) {
            var t = now + g * golpeGap;
            parciales.forEach(function(p) {
                var osc  = ctx.createOscillator();
                var gain = ctx.createGain();
                osc.connect(gain); gain.connect(ctx.destination);
                osc.type = 'sine';
                osc.frequency.value = p.freq;
                gain.gain.setValueAtTime(p.gain, t);
                gain.gain.exponentialRampToValueAtTime(0.001, t + p.decay);
                osc.start(t); osc.stop(t + p.decay);
            });
        }

    } else if (nombre === 'pitido') {
        // Pitido corto y agudo
        var osc  = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = 1000;
        gain.gain.setValueAtTime(0.9, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.start(now); osc.stop(now + 0.25);

    } else if (nombre === 'aplausos') {
        // 3 pitidos ascendentes (aviso de últimos 10 segundos)
        [660, 880, 1100].forEach(function(freq, i) {
            var osc  = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.connect(gain); gain.connect(ctx.destination);
            osc.frequency.value = freq;
            var t = now + i * 0.18;
            gain.gain.setValueAtTime(0.7, t);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
            osc.start(t); osc.stop(t + 0.15);
        });
    }
}

function format(s) {
    var m   = Math.floor(s / 60);
    var seg = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (seg < 10 ? '0' : '') + seg;
}

function togglePausa() {
    isPaused = !isPaused;
    if (isPaused) pauseStart = performance.now();
    else countdownDeadline += performance.now() - pauseStart;
    var btn = document.getElementById('btn-pausa');
    if (isPaused) {
        btn.textContent = 'REANUDAR';
        btn.className   = 'tbtn tbtn-success';
    } else {
        btn.textContent = 'PAUSA';
        btn.className   = 'tbtn tbtn-primary';
    }
    // La música sigue sonando siempre, independiente del timer
}

function reiniciarRound() {
    if (document.getElementById('btn-reiniciar').disabled) return;
    clearInterval(interval);
    if (isPaused) togglePausa();
    iniciarFase(esFaseTrabajo ? workTimeFijo : restTimeFijo, esFaseTrabajo);
}

function iniciarCuenta(segundos, actualizar, terminar) {
    clearInterval(interval);
    countdownDeadline = performance.now() + segundos * 1000;
    var ultimoSegundo = null;
    function tick() {
        if (isPaused) return;
        var restante = Math.max(0, Math.ceil((countdownDeadline - performance.now()) / 1000));
        if (restante !== ultimoSegundo) {
            ultimoSegundo = restante;
            actualizar(restante);
        }
        if (restante === 0) {
            clearInterval(interval);
            interval = null;
            terminar();
        }
    }
    tick();
    interval = setInterval(tick, 100);
}

function prepararEntrenamiento() {
    var workVal   = Number(document.getElementById('inWork').value);
    var restVal   = Number(document.getElementById('inRest').value);
    var roundsVal = Number(document.getElementById('inRounds').value);
    if (!Number.isFinite(workVal) || workVal <= 0 || workVal > 60 ||
        document.getElementById('inRest').value.trim() === '' ||
        !Number.isFinite(restVal) || restVal < 0 || restVal > 60 ||
        !Number.isSafeInteger(roundsVal) || roundsVal < 1 || roundsVal > 100 ||
        Math.round(workVal * 60) < 1 || (restVal > 0 && Math.round(restVal * 60) < 1)) {
        return alert('¡OSS! Usa tiempos de 1 segundo a 60 minutos, descanso de 0 a 60 minutos y de 1 a 100 peleas.');
    }

    workTimeFijo = Math.round(workVal * 60);
    restTimeFijo = Math.round(restVal * 60);
    roundTotal   = roundsVal;
    roundActual  = 1;
    entrenamientoActivo = true;

    // Desbloquear AudioContext con el clic del usuario
    getAudioCtx();

    document.getElementById('panel-config').style.display = 'none';
    document.getElementById('panel-timer').style.display  = 'flex';
    document.getElementById('btn-reiniciar').disabled     = true;

    // Reproducir música directamente desde el clic de INICIAR
    if (musicaSeleccionada) {
        document.getElementById('music-bar').style.display           = 'flex';
        document.getElementById('btn-activar-musica').style.display  = 'inline-flex';
        document.getElementById('btn-ant-cancion').style.display     = 'none';
        document.getElementById('btn-music-toggle').style.display    = 'none';
        document.getElementById('btn-sig-cancion').style.display     = 'none';
        document.getElementById('music-bar-estado').textContent      = 'Pulsa ACTIVAR en el control del TV para iniciar la música';
        document.getElementById('yt-player').style.display           = 'block';
        prepararReproductor();
    }

    document.getElementById('label-status').textContent = 'PREPÁRATE';
    document.getElementById('label-round').textContent  = 'COMBATE: 1 / ' + roundTotal;
    iniciarCuenta(40, function(restante) {
        document.getElementById('display-time').textContent = format(restante);
        if (restante <= 3 && restante > 0) playSound('pitido');
    }, function() {
        document.getElementById('btn-reiniciar').disabled = false;
        iniciarFase(workTimeFijo, true);
    });
}

function iniciarFase(segundos, esTrabajo) {
    timeSecs      = segundos;
    esFaseTrabajo = esTrabajo;
    document.getElementById('label-round').textContent = 'ROUND: ' + roundActual + ' / ' + roundTotal;
    playSound('alarma');
    document.getElementById('label-status').textContent = esTrabajo ? '¡COMBATE!' : 'DESCANSO';
    iniciarCuenta(segundos, function(restante) {
        timeSecs = restante;
        document.getElementById('display-time').textContent = format(restante);
        if (esTrabajo) {
            document.body.style.background = restante <= 10 ? 'var(--danger-bg)' : 'var(--work-bg)';
            if (restante === 10) playSound('aplausos');
        } else {
            document.body.style.background = 'var(--rest-bg)';
        }
        if (restante <= 3 && restante > 0) playSound('pitido');
    }, function() {
        if (esTrabajo && roundActual < roundTotal && restTimeFijo > 0) iniciarFase(restTimeFijo, false);
        else pasarSiguienteRound();
    });
}

function pasarSiguienteRound() {
    if (roundActual < roundTotal) {
        roundActual++;
        iniciarFase(workTimeFijo, true);
    } else {
        finalizar();
    }
}

function finalizar() {
    entrenamientoActivo = false;
    clearInterval(interval);
    clearInterval(progresoInterval);
    clearInterval(watchdogInterval);
    clearInterval(recuperacionInterval);
    watchdogInterval = null;
    progresoInterval = null;
    musicaPausada = true;
    musicaSeleccionada = null;
    playSound('alarma');
    if (ytReady) ytCmd('stopVideo');
    document.getElementById('yt-player').style.display = 'none';
    document.body.style.background = 'var(--default-bg)';
    document.getElementById('label-status').textContent    = 'COMBATES COMPLETADOS';
    document.getElementById('display-time').textContent    = 'OSS';
    document.getElementById('btn-pausa').style.display     = 'none';
    document.getElementById('btn-reiniciar').style.display = 'none';
    document.getElementById('music-bar').style.display     = 'none';
}

function salirEntrenamiento() {
    entrenamientoActivo = false;
    clearInterval(interval);
    clearInterval(progresoInterval);
    clearInterval(watchdogInterval);
    interval = null;
    progresoInterval = null;
    watchdogInterval = null;
    musicaPausada = true;
    isPaused = false;
    if (ytReady) ytCmd('stopVideo');
    document.getElementById('yt-player').style.display = 'none';
    document.getElementById('music-bar').style.display = 'none';
    document.getElementById('panel-timer').style.display = 'none';
    document.getElementById('panel-config').style.display = 'none';
    document.getElementById('pantalla-inicio').style.display = 'flex';
    document.body.style.background = 'var(--default-bg)';
    document.getElementById('btn-pausa').textContent = 'PAUSA';
    document.getElementById('btn-pausa').className = 'tbtn tbtn-primary';
}
