import { generateQimenChart } from '../lib/qimen/engine';

const timestamp = process.argv[2] ?? '2001-08-27T09:30:00+08:00';
const datetime = new Date(timestamp);

if (Number.isNaN(datetime.getTime())) {
  throw new Error(`Invalid timestamp: ${timestamp}`);
}

process.stdout.write(`${JSON.stringify(generateQimenChart(datetime))}\n`);
