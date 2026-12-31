const { PAIRING_NUMBER } = require('../../config/constants');
const logger = require('../../utils/logger');

// Número elegido para vincular con código. undefined = aún sin decidir,
// '' = código QR, cualquier otro = dígitos para requestPairingCode.
let numeroElegido;

/** Un número válido son solo dígitos, con código de país (8 a 15). */
function esNumeroValido(digitos) {
    return digitos.length >= 8 && digitos.length <= 15;
}

/**
 * Pregunta en la terminal el número para vincular con código. Enter (vacío)
 * usa el QR. Solo se pregunta si hay terminal interactiva: en segundo plano
 * (nohup, pm2, docker) se usa el QR directamente.
 */
async function preguntarNumero() {
    if (!process.stdin.isTTY) {
        logger.warn('[BOT] Sin terminal interactiva: se usará el código QR.');
        return '';
    }

    const readline = require('readline/promises');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
        for (;;) {
            const respuesta = (await rl.question(
                '\n🔑 ¿Vincular con código? Escribe tu número con código de país (solo dígitos) o pulsa Enter para usar el QR: '
            )).trim();
            if (!respuesta) {
                logger.info('📱 Vinculación con código QR.');
                return '';
            }
            const digitos = respuesta.replace(/\D/g, '');
            if (esNumeroValido(digitos)) {
                return digitos;
            }
            logger.warn('Número inválido: escribe solo dígitos con código de país (8 a 15) o pulsa Enter para usar el QR.');
        }
    } finally {
        rl.close();
    }
}

/**
 * Decide una sola vez por proceso cómo vincular WhatsApp:
 *   1. PAIRING_NUMBER del .env (si es válido).
 *   2. Si la sesión ya está vinculada, no se pregunta.
 *   3. Si no, se pregunta en la terminal (Enter = QR).
 * En las reconexiones se reutiliza la decisión.
 */
async function resolverNumeroVinculacion(registrado) {
    if (numeroElegido !== undefined) return numeroElegido;

    if (PAIRING_NUMBER) {
        if (esNumeroValido(PAIRING_NUMBER)) {
            numeroElegido = PAIRING_NUMBER;
            return numeroElegido;
        }
        logger.warn(`[BOT] PAIRING_NUMBER no parece un número válido (${PAIRING_NUMBER}); se ignorará.`);
    }

    numeroElegido = registrado ? '' : await preguntarNumero();
    return numeroElegido;
}

module.exports = { resolverNumeroVinculacion, esNumeroValido };
