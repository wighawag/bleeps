/**
 * The entry the processor's bundle is built from (`web/melody-indexer/build.mjs`):
 * one self-contained file exporting `createProcessor`, the shape
 * `etherfold run -p` takes. Its bytes are the processor's identity, so a change
 * to them is a new generation, folded from the stored events beside the live one.
 */
import {melodyProcessor} from './processor.js';

export const createProcessor = () => melodyProcessor;
