'use strict';
const memberManage = require('../member-manage');

(async () => {
  try {
    const r1 = await memberManage.backfillCopilotCaseLibrary();
    console.log('backfill 1:', r1);
    const r2 = await memberManage.backfillCopilotCaseLibrary();
    console.log('backfill 2:', r2);
    const dash = await memberManage.getCopilotAnalytics();
    console.log('queue:', dash.dashboard?.queue);
    console.log('cases:', dash.dashboard?.caseLibrary?.total);
  } catch (e) {
    console.error(e);
  }
  process.exit(0);
})();
