import { loadConfig } from './config.ts';
import { createInfercomClient } from './infercom.ts';
import { createServer } from './server.ts';

const config = loadConfig();
if (!config.infercomApiKey) {
  console.error('INFERCOM_API_KEY is not set. Refusing to start.');
  process.exit(1);
}

const server = createServer({ config, infercom: createInfercomClient(config) });
server.listen(config.port, () => console.log(`Listening on port ${config.port}`));
