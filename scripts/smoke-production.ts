import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';

const HOST = '127.0.0.1';
const STARTUP_TIMEOUT_MS = 60_000;
const SHUTDOWN_TIMEOUT_MS = 5_000;

function resolveNpmCommand() {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

function getOpenPort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();

    server.once('error', reject);
    server.listen(0, HOST, () => {
      const address = server.address();

      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('无法分配生产冒烟端口'));
        return;
      }

      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(port);
      });
    });
  });
}

function waitForExit(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(child.exitCode);
  }

  return new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
}

async function waitForReady(baseUrl: string, server: ChildProcess) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`生产服务器提前退出，退出码 ${server.exitCode}`);
    }

    try {
      const response = await fetch(baseUrl, {
        signal: AbortSignal.timeout(2_000),
      });

      if (response.ok) {
        return;
      }
    } catch {
      // Startup polling intentionally retries until the bounded deadline.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`生产服务器在 ${STARTUP_TIMEOUT_MS}ms 内未就绪`);
}

async function stopServer(server: ChildProcess) {
  if (server.exitCode !== null) {
    return;
  }

  server.kill('SIGTERM');
  const stopped = await Promise.race([
    waitForExit(server).then(() => true),
    new Promise<false>((resolve) =>
      setTimeout(() => resolve(false), SHUTDOWN_TIMEOUT_MS),
    ),
  ]);

  if (!stopped && server.exitCode === null) {
    server.kill('SIGKILL');
    await waitForExit(server);
  }
}

async function main() {
  const port = await getOpenPort();
  const baseUrl = `http://${HOST}:${port}`;
  const npmCommand = resolveNpmCommand();
  const require = createRequire(import.meta.url);
  const nextCli = require.resolve('next/dist/bin/next');
  let serverOutput = '';
  const server = spawn(
    process.execPath,
    [nextCli, 'start', '--hostname', HOST, '--port', String(port)],
    {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const collectOutput = (chunk: Buffer | string) => {
    serverOutput = `${serverOutput}${chunk.toString()}`.slice(-20_000);
  };

  server.stdout?.on('data', collectOutput);
  server.stderr?.on('data', collectOutput);

  try {
    await waitForReady(baseUrl, server);
    console.log(`Production server ready at ${baseUrl}`);

    const smoke = spawn(npmCommand, ['run', 'smoke:runtime'], {
      env: { ...process.env, SMOKE_BASE_URL: baseUrl },
      stdio: 'inherit',
    });
    const exitCode = await waitForExit(smoke);

    if (exitCode !== 0) {
      throw new Error(`生产冒烟失败，退出码 ${exitCode ?? 'signal'}`);
    }
  } catch (error) {
    if (serverOutput.trim()) {
      console.error('Production server output:\n', serverOutput.trim());
    }

    throw error;
  } finally {
    await stopServer(server);
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
