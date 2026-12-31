# 🚀 Despliegue

Cómo mantener el bot corriendo 24/7.

## Opciones de hosting

| Opción | Ventaja | Desventaja |
|---|---|---|
| **PC propia** (Windows/Linux/macOS) | Gratis, fácil | Debe estar encendida |
| **VPS** (DigitalOcean, Vultr, Hetzner, AWS) | 24/7, IP fija | Cuesta ~$4-6/mes |
| **Raspberry Pi** | Barata, 24/7 | Setup manual |
| **Teléfono con Termux** | Gratis | Android puede matar el proceso |

## Ejecución en segundo plano

### Linux/macOS — `tmux` (recomendado)

```bash
sudo apt install tmux        # Ubuntu/Debian
tmux new -s bot              # nueva sesión
npm start                    # dentro de tmux
# Salir sin cerrar: Ctrl+B, luego D
# Volver: tmux attach -t bot
```

### Linux/macOS — `systemd` (arranque automático)

Crea `/etc/systemd/system/bhk-bot.service`:

```ini
[Unit]
Description=BHK WhatsApp Bot
After=network.target mysql.service

[Service]
WorkingDirectory=/ruta/a/bhk-whatsapp-bot
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=10
User=tu-usuario

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable bhk-bot   # auto-arranque
sudo systemctl start bhk-bot
sudo systemctl status bhk-bot
sudo journalctl -u bhk-bot -f   # ver logs
```

### Windows — `pm2`

```powershell
npm install -g pm2
pm2 start bhk-bot.js --name bhk-bot
pm2 save
pm2 startup   # seguir instrucciones para auto-arranque
pm2 logs bhk-bot
```

### Termux

```bash
nohup npm start > bot.log 2>&1 &   # o usar tmux
```

Guía completa: [TERMUX.md](../TERMUX.md#11-mantener-el-bot-activo)

## Notas para VPS sin pantalla

- El QR se imprime en la **terminal** (sin navegador ni ventana): basta con ejecutar `npm start`. Si no hay terminal interactiva (`pm2`, `nohup`), el bot usa el QR; para vincular con **código**, define `PAIRING_NUMBER` en `.env` (ese número recibe un código de 8 caracteres)
- Para mantener la sesión vinculada entre servidores, **copia la carpeta `session/`** (contiene los archivos JSON de autenticación)
- La reconexión automática (backoff 1s → 30s) viene incluida en el adaptador; el bot no se cae por cortes de red

## Base de datos en el servidor

No hay que instalar nada: el bot usa SQLite (`node:sqlite`) y guarda todo en
`data/bhk.db`. Necesita **Node 22.5+** (24+ recomendado).

- Haz copia de seguridad del archivo `data/bhk.db` (y sus `-wal`/`-shm` si el bot está corriendo).
- Esa carpeta está en `.gitignore`: nunca se sube al repositorio.
- `ACCESO=activado` limita el bot a los números y grupos que actives.

## Actualización del bot

```bash
git pull origin main
npm install
# reiniciar según el gestor usado (pm2 restart bhk-bot / systemctl restart bhk-bot)
```
