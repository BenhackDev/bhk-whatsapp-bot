#!/usr/bin/env node
/**
 * check-ffmpeg.js — Diagnóstico de ffmpeg y ffprobe.
 *
 * Uso:  node scripts/check-ffmpeg.js
 *
 * Imprime las mismas rutas que prueba el bot (.sts/.sta, .s/.st), si el
 * archivo existe, si se puede ejecutar y qué versión responde. Sirve para
 * saber si el problema es que falta el binario, que no es ejecutable o que
 * el proceso del bot no lo ve.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PREFIJO_TERMUX = '/data/data/com.termux/files/usr/bin';

function candidatos(nombre, variable) {
    return [...new Set([
        process.env[variable],
        nombre,
        process.env.PREFIX ? path.join(process.env.PREFIX, 'bin', nombre) : null,
        `${PREFIJO_TERMUX}/${nombre}`,
        `/usr/bin/${nombre}`,
        `/usr/local/bin/${nombre}`
    ].filter(Boolean))];
}

function probar(candidate) {
    const resultado = { ruta: candidate, existe: false, version: null, error: null };

    try {
        resultado.existe = fs.existsSync(candidate);
    } catch (err) {
        resultado.error = `existsSync: ${err.code || err.message}`;
    }

    try {
        const salida = execFileSync(candidate, ['-version'], { timeout: 5000, stdio: 'pipe' });
        resultado.version = String(salida).split('\n')[0].trim();
    } catch (err) {
        const detalle = err.code ? `${err.code}: ${err.message}` : err.message;
        resultado.error = resultado.error ? `${resultado.error} | ${detalle}` : detalle;
    }

    return resultado;
}

function revisar(nombre, variable) {
    const lista = candidatos(nombre, variable);
    console.log(`\n=== ${nombre} ===`);

    let encontrado = null;
    for (const candidate of lista) {
        const r = probar(candidate);
        if (r.version) {
            encontrado = r;
            console.log(`  OK      ${r.ruta}`);
            console.log(`          ${r.version}`);
        } else if (r.existe) {
            console.log(`  FALLA   ${r.ruta}`);
            console.log(`          existe pero no se ejecuta → ${r.error}`);
        } else {
            console.log(`  ausente ${r.ruta}  (${r.error || 'no existe'})`);
        }
    }

    return encontrado;
}

console.log('Diagnóstico de ffmpeg/ffprobe');
console.log('-----------------------------');
console.log(`Node:     ${process.version}`);
console.log(`Plataforma: ${process.platform} ${process.arch}`);
console.log(`PREFIX:   ${process.env.PREFIX || '(sin PREFIX)'}`);
console.log(`PATH:     ${process.env.PATH || '(vacío)'}`);

const ffmpeg = revisar('ffmpeg', 'FFMPEG_PATH');
const ffprobe = revisar('ffprobe', 'FFPROBE_PATH');

console.log('\n=== Resultado ===');
console.log(`ffmpeg:  ${ffmpeg ? ffmpeg.ruta : 'NO DISPONIBLE'}`);
console.log(`ffprobe: ${ffprobe ? ffprobe.ruta : 'NO DISPONIBLE (el bot funciona igual, sin medir duración)'}`);

if (!ffmpeg) {
    console.log('\nEl bot avisará que ffmpeg no está instalado. Qué hacer:');
    console.log('  1) pkg update && pkg install -y ffmpeg     (Termux)');
    console.log('     sudo apt install -y ffmpeg              (Linux)');
    console.log('  2) ffmpeg -version                          (debe responder)');
    console.log('  3) Si instalaste en otra ruta, añade al .env:');
    console.log('     FFMPEG_PATH=/ruta/completa/a/ffmpeg');
    console.log('     FFPROBE_PATH=/ruta/completa/a/ffprobe');
} else if (!ffprobe) {
    console.log('\nffmpeg funciona pero falta ffprobe: los stickers con sonido');
    console.log('seguirán funcionando con duraciones por defecto.');
}

process.exitCode = ffmpeg ? 0 : 1;
