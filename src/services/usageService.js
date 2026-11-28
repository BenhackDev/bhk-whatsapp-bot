const db = require('../config/database');

async function logUsage(command, userId) {
    if (!db.isDisponible()) return;
    try {
        await db.run(
            'INSERT INTO uso_bot (id_usuario, comando) VALUES (?, ?)',
            [userId, command]
        );
    } catch (e) {}
}

module.exports = { logUsage };
