/** Run by the crash test: switches a hub over, and dies without warning at the step it is given. */
import { openHub } from './open-hub';
import { testHubOptions } from './test-hub-options';

const [dir = '', stop = ''] = process.argv.slice(2);
await openHub({
  ...testHubOptions(dir),
  reached: (step) => {
    if (step === stop) process.kill(process.pid, 'SIGKILL');
  },
});
process.stdout.write('not killed\n');
process.exit(0);
