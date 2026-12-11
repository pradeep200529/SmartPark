const { spawn } = require('node:child_process');
const path = require('node:path');

const root = __dirname;
const processes = [
  {
    name: 'server',
    command: process.execPath,
    args: ['--watch', 'server.js'],
    cwd: path.join(root, 'server')
  },
  {
    name: 'client',
    command: process.execPath,
    args: ['node_modules/vite/bin/vite.js'],
    cwd: path.join(root, 'client')
  }
];

const children = processes.map(({ name, command, args, cwd }) => {
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    env: process.env
  });

  child.on('exit', (code, signal) => {
    if (signal) return;
    console.error(`${name} exited with code ${code ?? 0}`);
  });

  return child;
});

const stop = () => {
  children.forEach((child) => child.kill());
  process.exit();
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
