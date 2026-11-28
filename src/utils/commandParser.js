const { PREFIXES } = require('../config/constants');

// `#` siempre funciona: #bot on, #actibot, #reg y #perfil no dependen del
// PREFIX_LIST del .env (que suele ser solo ".").
const PREFIJO_FIJO = '#';

function parseCommand(body) {
    if (!body) return null;

    const texto = String(body).trim();
    if (!texto) return null;

    const prefix = texto.startsWith(PREFIJO_FIJO)
        ? PREFIJO_FIJO
        : PREFIXES.find((p) => p && texto.startsWith(p));

    if (!prefix) return null;

    const withoutPrefix = texto.slice(prefix.length).trim();
    if (!withoutPrefix) return null;

    const parts = withoutPrefix.split(/\s+/);
    const command = parts[0]?.toLowerCase();
    const args = parts.slice(1).join(' ');
    return { prefix, command, args, fullBody: body };
}

function getUserId(message) {
    return message.author || message.from;
}

module.exports = { parseCommand, getUserId };
