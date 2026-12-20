// npm run serve [-- port]: serve probe/web locally and print the URL (a free port unless one is given).
const { serve, WEB } = require('./lib');
serve(WEB, +(process.argv[2] || 0)).then((s) => console.log(`The Lamplighters: ${s.url}   (Ctrl+C to stop)`));
