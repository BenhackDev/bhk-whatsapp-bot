const { parseCommand, getUserId } = require('../utils/commandParser');
const { routeCommand } = require('../commands/index');
const { consumirAudioPendiente } = require('../commands/stickerSonido');
const { logUsage } = require('../services/usageService');
const { SELF_CHAT } = require('../config/constants');
const logger = require('../utils/logger');

async function handleMessage(message, client) {
    try {
        if (message.fromMe && !SELF_CHAT) return;

        // .sts: el audio pendiente debe consumirse ANTES del routing, porque
        // una nota de voz no es un comando y se perdería como mensaje vacío.
        if (await consumirAudioPendiente(client, message)) {
            await logUsage('sts', getUserId(message));
            return;
        }

        const parsed = parseCommand(message.body);
        if (!parsed) return;

        await routeCommand(parsed, message, client);

        await logUsage(parsed.command, getUserId(message));
    } catch (error) {
        logger.debug('[Message] Error procesando mensaje:', error);
    }
}

module.exports = { handleMessage };
