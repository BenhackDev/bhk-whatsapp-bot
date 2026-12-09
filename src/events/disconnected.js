const logger = require('../utils/logger');

function handleDisconnected(reason) {
    const code = typeof reason === 'object' && reason !== null ? reason.statusCode : reason;
    if (code) {
        logger.warn(`🔌 Desconectado de WhatsApp (código ${code}). Intentando reconectar...`);
    } else {
        logger.warn('🔌 Desconectado de WhatsApp. Intentando reconectar...');
    }
    const detalle = (typeof reason === 'object' && reason !== null && reason.message) || reason;
    logger.debug('[Disconnect] Motivo:', detalle);
}

module.exports = { handleDisconnected };
