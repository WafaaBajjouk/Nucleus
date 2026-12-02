const http = require('node:http');
const { createActivity } = require('./services/activity.cjs');
const { createInstances } = require('./services/instances.cjs');
const { listExamples } = require('./models/example-catalogue.cjs');
const {
  createPublicRepositories,
} = require('./services/public-repositories.cjs');
const { createAppController } = require('./controllers/app-controller.cjs');
const activity = createActivity();
const instances = createInstances({ autoVerify: true, activity });
const repositories = createPublicRepositories({
  activity,
  usedBy: async (projectId) =>
    (await instances.list())
      .filter((item) => item.projectId === projectId)
      .map((item) => ({
        launching:
          item.runtimeStatus === 'starting' ||
          (item.status === 'starting' && item.runtimeStatus === 'unknown'),
      })),
});
const app = createAppController({
  instances,
  getExamples: listExamples,
  repositories,
  activity,
});
const server = http.createServer(app);

server.on('error', (error) => {
  console.error(`Could not start Nucleus: ${error.message}`);
  process.exitCode = 1;
});

const port = Number(process.env.PORT || 8000);
server.listen(port, '127.0.0.1', () => {
  console.log(`Nucleus is running at http://localhost:${port}`);
  console.log('Press Ctrl+C to stop.');
  instances
    .verifyAll()
    .then((checked) => {
      if (checked.length)
        console.log(`Verified ${checked.length} running app(s) at startup.`);
    })
    .catch(() => {});
});
