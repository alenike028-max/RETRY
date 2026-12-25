// Prints everything the co-driver can say, as JSON. Usage: node tools/voice/lines.mjs > lines.json
import process from 'node:process';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, watch: null, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { allLines } = await server.ssrLoadModule('/src/ui/crewLines.ts');
process.stdout.write(JSON.stringify({ it: allLines('it'), en: allLines('en') }));
await server.close();
