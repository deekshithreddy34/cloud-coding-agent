
import { env } from 'node:process';

const key = env.OPENROUTER_API_KEY;
if (!key) throw new Error('Set OPENROUTER_API_KEY in apps/agent/.env');

const response = await fetch('https://openrouter.ai/api/alpha/decisions', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    model: 'antdigital/lingdt-decision-fast-1.0:free',
    state: 'The README has installation steps but gives no test command.',
    questions: {
      has_test_command: {
        type: 'noul',
        instructions: 'Does the README provide a command for running tests?',
        criteria: {
          true: 'The README includes a test command.',
          false: 'The README omits a test command.',
        },
      },
    },
  }),
});

console.log(response.status, await response.json());