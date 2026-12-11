const cfg = require('./config');
const { open } = require('./db');
const { createApp } = require('./app');

const db = open(cfg.dbPath);
const app = createApp(db);

app.listen(cfg.port, () => {
  console.log('StayDesk is running at http://localhost:' + cfg.port);
});
