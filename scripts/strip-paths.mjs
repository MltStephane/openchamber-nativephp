import { readFileSync, writeFileSync } from 'node:fs';

/** The bundler writes the folder of this machine in `__dirname`: a published bundle must not carry it. */
const [file] = process.argv.slice(2);
writeFileSync(file, readFileSync(file, 'utf8').replaceAll(`${process.cwd()}/`, './'));
