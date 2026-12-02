const qrcode = require('qrcode-terminal');
const logger = require('../utils/logger');

// Baileys emite un QR nuevo cada ~20 s hasta que lo escaneas. Se imprime cada
// código distinto (no solo el primero) para que el QR no "desaparezca" si
// expira o si el bot reconecta con una sesión nueva.
let ultimoQr = null;

function handleQr(qr) {
    if (!qr || qr === ultimoQr) return;
    ultimoQr = qr;
    logger.info('📱 Esperando escaneo QR...');
    logger.raw('');
    logger.raw('📱 ESCANEA ESTE CÓDIGO QR CON WHATSAPP:');
    qrcode.generate(qr, { small: true });
    logger.raw('');
    logger.raw('⚠️  Abre WhatsApp > Menú > Dispositivos vinculados > Vincular dispositivo');
    logger.raw('');
}

module.exports = { handleQr };
