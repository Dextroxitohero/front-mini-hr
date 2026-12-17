/// <reference types="node" />
// jsdom no expone TextEncoder/TextDecoder; React Router los necesita al importarse.
// Se carga en setupFiles (antes que cualquier módulo de prueba).
import { TextDecoder, TextEncoder } from 'node:util';

Object.assign(globalThis, { TextEncoder, TextDecoder });
