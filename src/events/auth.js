const logger = require('../utils/logger');
const { PAIRING_NUMBER } = require('../config/constants');

// La confirmación "✅ Sesión autenticada" la muestra la capa CLI
// (startup.done) cuando el cliente queda listo.
function handleAuthenticated() {
    // Sin salida: el estado se refleja en el frame final.
}

function handleAuthFailure(msg) {
    logger.warn('❌ Error de autenticación:', msg);
    logger.warn(PAIRING_NUMBER
        ? 'ℹ️ Reinicia el bot para pedir un nuevo código de vinculación.'
        : 'ℹ️ Escanea un nuevo código QR (reinicia el bot si no aparece).');
}

module.exports = { handleAuthenticated, handleAuthFailure };
