const { parseCommand, getUserId } = require('../utils/commandParser');
const { routeCommand } = require('../commands/index');
const { consumirAudioPendiente } = require('../commands/stickerSonido');
const { continuarRegistro } = require('../commands/registro');
const { logUsage } = require('../services/usageService');
const { verificarAcceso, enviarAvisoSinAcceso } = require('../services/accessService');
const { SELF_CHAT } = require('../config/constants');
const logger = require('../utils/logger');

async function handleMessage(message, client) {
    try {
        if (message.fromMe && !SELF_CHAT) return;

        const parsed = parseCommand(message.body);

        // #reg: el usuario responde con texto libre (nombre y alias), así que
        // el flujo se atiende antes de la compuerta y del router.
        if (await continuarRegistro(client, message, parsed)) return;

        // Compuerta de acceso: solo usuarios/grupos activados (o fromMe).
        // Se evalúa antes de cualquier comando o audio pendiente.
        const acceso = await verificarAcceso(message, parsed);

        if (!acceso.ok) {
            if (acceso.avisar) {
                await enviarAvisoSinAcceso(client, message);
            }
            return;
        }

        // .sts: el audio pendiente debe consumirse ANTES del routing, porque
        // una nota de voz no es un comando y se perdería como mensaje vacío.
        if (await consumirAudioPendiente(client, message)) {
            await logUsage('sts', getUserId(message));
            return;
        }

        if (!parsed) return;

        await routeCommand(parsed, message, client);

        await logUsage(parsed.command, getUserId(message));
    } catch (error) {
        logger.debug('[Message] Error procesando mensaje:', error);
    }
}

module.exports = { handleMessage };
