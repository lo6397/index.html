#!/usr/bin/env node

// Usage: npm run update -- <csv-file> [server-url]
// Env:   DASHBOARD_URL, DASHBOARD_PASSWORD

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const csvPath = process.argv[2];
const serverUrl = process.argv[3] || process.env.DASHBOARD_URL || 'http://localhost:3000';
const password = process.env.DASHBOARD_PASSWORD || 'changeme';

if (!csvPath) {
  console.error('Usage: npm run update -- <path-to-csv> [server-url]');
  console.error('  Env: DASHBOARD_URL (default http://localhost:3000)');
  console.error('       DASHBOARD_PASSWORD');
  process.exit(1);
}

const csvFile = path.resolve(csvPath);
if (!fs.existsSync(csvFile)) {
  console.error('File not found:', csvFile);
  process.exit(1);
}

const csvData = fs.readFileSync(csvFile);
const boundary = '----FormBoundary' + Math.random().toString(36).slice(2);

const body = Buffer.concat([
  Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="csv"; filename="${path.basename(csvFile)}"\r\n` +
    `Content-Type: text/csv\r\n\r\n`
  ),
  csvData,
  Buffer.from(`\r\n--${boundary}--\r\n`)
]);

const url = new URL('/upload', serverUrl);
const transport = url.protocol === 'https:' ? https : http;

const req = transport.request(url, {
  method: 'POST',
  headers: {
    'Content-Type': `multipart/form-data; boundary=${boundary}`,
    'Content-Length': body.length,
    'X-Dashboard-Password': password
  }
}, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    if (res.statusCode === 200) {
      const json = JSON.parse(data);
      console.log(`Dashboard updated: ${json.months} months, ${json.regions} regions`);
    } else {
      console.error(`Error ${res.statusCode}:`, data);
      process.exit(1);
    }
  });
});

req.on('error', err => {
  console.error('Request failed:', err.message);
  process.exit(1);
});

req.write(body);
req.end();
