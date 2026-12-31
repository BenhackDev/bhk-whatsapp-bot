const PREFIXES = (process.env.PREFIX_LIST || '.').split(',');
const SESSION_NAME = process.env.SESSION_NAME || 'session-client-one';
/** Número para vincular con código (solo dígitos); vacío = QR. */
const PAIRING_NUMBER = (process.env.PAIRING_NUMBER || '').replace(/\D/g, '');
const SELF_CHAT = process.env.SELF_CHAT !== 'false';

/**
 * Control de acceso:
 *   activado -> solo responde a usuarios y grupos activados (recomendado)
 *   abierto  -> responde a cualquiera (comportamiento anterior)
 */
const ACCESO = (process.env.ACCESO || 'activado').trim().toLowerCase() === 'abierto'
    ? 'abierto'
    : 'activado';

/** Números con permisos de administración (solo dígitos, separados por coma). */
const OWNER_NUMBERS = (process.env.OWNER_NUMBER || process.env.OWNER_NUMBERS || '')
    .split(',')
    .map((n) => n.replace(/\D/g, ''))
    .filter(Boolean);

/** Código que un usuario pendiente puede escribir con `.activar <código>`. */
const CLAVE_ACTIVACION = (process.env.ACTIVATION_CODE || '').trim();

module.exports = {
    PREFIXES,
    SESSION_NAME,
    PAIRING_NUMBER,
    SELF_CHAT,
    ACCESO,
    OWNER_NUMBERS,
    CLAVE_ACTIVACION
};
