import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseDocument } from 'yaml';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export async function readWorkflows(directory=resolve(root,'.github/workflows')){
  const result={};
  for(const file of (await readdir(directory)).filter(f=>/\.ya?ml$/.test(f)).sort()){
    const doc=parseDocument(await readFile(resolve(directory,file),'utf8'),{uniqueKeys:true});
    if(doc.errors.length)throw doc.errors[0];
    result[file]=doc.toJS({maxAliasCount:0});
  }
  return result;
}
// Evaluate only the small documented expression subset used by authorization gates.
// Unknown syntax fails closed; missing context properties follow GitHub's empty-string behavior.
export function evaluateGate(expression,context){
 assert.equal(typeof expression,'string','Every job needs an authorization expression');
 const source=expression.trim().replace(/^\$\{\{\s*|\s*\}\}$/g,'');
 const tokens=source.match(/'[^']*'|[a-zA-Z_][a-zA-Z0-9_.]*|==|!=|&&|\|\||\(|\)/g)||[];
 assert.equal(tokens.join(''),source.replace(/\s+(?=(?:[^']*'[^']*')*[^']*$)/g,''),'Unsupported authorization syntax');
 let index=0;
 const value=()=>{const token=tokens[index++];assert.ok(token,'Incomplete authorization expression');if(token==='('){const result=or();assert.equal(tokens[index++],')');return result;}if(token.startsWith("'"))return token.slice(1,-1);assert.match(token,/^[a-zA-Z_][a-zA-Z0-9_.]*$/);return token.split('.').reduce((obj,key)=>obj?.[key],context)??'';};
 const comparison=()=>{const a=value(),operator=tokens[index];if(operator!=='=='&&operator!=='!=')return Boolean(a);index++;const b=value();const equal=typeof a==='string'&&typeof b==='string'?a.toLowerCase()===b.toLowerCase():a===b;return operator==='=='?equal:!equal;};
 const and=()=>{let result=comparison();while(tokens[index]==='&&'){index++;const next=comparison();result=result&&next;}return result;};
 const or=()=>{let result=and();while(tokens[index]==='||'){index++;const next=and();result=result||next;}return result;};
 const result=or();assert.equal(index,tokens.length,'Unexpected authorization tokens');return Boolean(result);
}

export function ownerContext(overrides={}){
  return {github:{repository:'kpok/Tictactoe',repository_id:'969630128',repository_owner_id:'10676481',actor_id:'10676481',actor:'kpok',triggering_actor:'kpok',ref:'refs/heads/main',event_name:'push',...overrides}};
}
const workflowJobs={
  'ci-pipeline.yml':['android-build','android-emulator-e2e','build-and-unit-tests','playwright','release-upgrade'],
  'deploy.yml':['package'],
  'ios-build.yml':['ios-build'],
  'release-dry-run.yml':['dry-run-android','dry-run-render'],
  'repo-diagnostics.yml':['actions-smoke','diagnostics','jekyll-smoke'],
  'google-play-internal.yml':['deploy-render','sign-and-publish','validate','verify']
};
export async function readPins(){return JSON.parse(await readFile(resolve(root,'.github/action-pins.json'),'utf8'));}
export function checkPolicy(workflows,pins){
  assert.deepEqual(Object.keys(workflows).sort(),Object.keys(workflowJobs).sort(),'Unreviewed workflow');
  let total=0;const groups=new Set();
  for(const [file,w] of Object.entries(workflows)){
    const ci=file==='ci-pipeline.yml';
    const ios=file==='ios-build.yml';
    assert.deepEqual(w.permissions,{},`${file}: token must default to no permissions`);
    assert.equal(w.concurrency,undefined,`${file}: authorization must precede concurrency`);
    assert.deepEqual(Object.keys(w.on).sort(),ci?['push','workflow_call','workflow_dispatch']:ios?['push','workflow_dispatch']:['workflow_dispatch'],`${file}: unexpected trigger`);
    if(ci||ios)assert.deepEqual(w.on.push,{branches:ios?['main','mobile-render-ios','nearby-connections']:['main','nearby-connections']});
    assert.deepEqual(Object.keys(w.jobs).sort(),workflowJobs[file],`${file}: unreviewed job`);
    for(const [name,job] of Object.entries(w.jobs)){
      total++;const label=`${file}/${name}`;
      assert.deepEqual(job.permissions,{contents:'read'},`${label}: excessive token permissions`);
      assert.equal(job.secrets,undefined,`${label}: do not inherit secrets`);
      let gate=job.if;
      if(name==='deploy-render'){
        const suffix=' && inputs.deploy_render';
        assert.ok(gate.endsWith(suffix));
        gate=gate.slice(0,-suffix.length);
      }
      if(name==='sign-and-publish'){
        const prefix='!cancelled() && ';
        const suffix=" && needs.verify.result == 'success' && (needs.deploy-render.result == 'success' || (inputs.deploy_render == false && needs.deploy-render.result == 'skipped'))";
        assert.ok(gate.startsWith(prefix)&&gate.endsWith(suffix));
        gate=gate.slice(prefix.length,-suffix.length);
      }
      for(const event_name of ['push','workflow_dispatch']){
        assert.equal(evaluateGate(gate,ownerContext({event_name})),ci||ios||event_name==='workflow_dispatch',`${label}: trusted event blocked`);
      }
      if(ci||ios)assert.equal(evaluateGate(gate,ownerContext({ref:'refs/heads/nearby-connections'})),true);
      if(ios)assert.equal(evaluateGate(gate,ownerContext({ref:'refs/heads/mobile-render-ios'})),true);
      const denied=[{repository:'attacker/Tictactoe'},{repository:'kpok/other'},{repository_id:'999'},{repository_owner_id:'999'},{actor_id:'999'},{actor:'collaborator'},{triggering_actor:'collaborator'},{actor:'dependabot[bot]',actor_id:'49699333'},{ref:'refs/heads/feature'},{ref:'refs/tags/main'}];
      for(const event_name of ['pull_request','pull_request_target','workflow_run','workflow_call','repository_dispatch','schedule','release','issue_comment'])denied.push({event_name});
      for(const key of Object.keys(ownerContext().github))denied.push({[key]:undefined});
      for(const bad of denied)assert.equal(evaluateGate(gate,ownerContext({event_name:'workflow_dispatch',...bad})),false,`${label}: unauthorized context ${JSON.stringify(bad)}`);
      if(name==='verify'){
        assert.equal(job.uses,'./.github/workflows/ci-pipeline.yml');
        assert.equal(job.needs,'validate');
        assert.deepEqual(job.with,{version_code:'${{ inputs.version_code }}',mobile_api_url:"${{ needs.validate.outputs.mobile_api_url }}"});
        for(const key of ['steps','runs-on','concurrency','environment','env'])assert.equal(job[key],undefined,`${label}: unexpected caller property`);
        continue;
      }
      assert.equal(job.uses,undefined,`${label}: unreviewed reusable job`);
      assert.equal(job['runs-on'],ios?'macos-26':ci&&name==='playwright'?'ubuntu-24.04':'ubuntu-latest',`${label}: hosted runner required`);
      assert.ok(Number.isInteger(job['timeout-minutes'])&&job['timeout-minutes']>0&&job['timeout-minutes']<=25,`${label}: bounded timeout required`);
      assert.equal(job.concurrency?.['cancel-in-progress'],false,`${label}: no cancellation of trusted work`);
      const group=job.concurrency?.group;
      assert.equal(group,`trusted-threefold-${ci?'${{ github.workflow }}-':''}${name}${name==='build-and-unit-tests'?'-${{ matrix.node }}':''}`);
      assert.ok(!groups.has(group),`${label}: shared concurrency group`);groups.add(group);
      if(name==='sign-and-publish'){
        assert.deepEqual(job.needs,['verify','deploy-render']);assert.equal(job.environment,'google-play-internal');
      }else if(name==='deploy-render'){
        assert.deepEqual(job.needs,['validate','verify']);assert.equal(job.environment,'render-internal');
        const steps=job.steps.filter(step=>JSON.stringify(step).includes('secrets.'));
        assert.equal(steps.length,1);
        assert.equal(steps[0].run,'node scripts/deploy-render.js');
        assert.deepEqual(steps[0].env,{RENDER_API_KEY:'${{ secrets.RENDER_API_KEY }}',RENDER_SERVICE_ID:'${{ vars.RENDER_SERVICE_ID }}',THREEFOLD_API_URL:'${{ needs.validate.outputs.mobile_api_url }}',
          CHAT_FREEFORM_ENABLED:'${{ inputs.enable_chat }}',
          CHAT_REPORT_WEBHOOK_URL:"${{ inputs.enable_chat && secrets.CHAT_REPORT_WEBHOOK_URL || '' }}",
          CHAT_SUSPENSIONS_REDIS_URL:"${{ inputs.enable_chat && secrets.CHAT_SUSPENSIONS_REDIS_URL || '' }}",
          CHAT_SUSPENSIONS_REDIS_READ_TOKEN:"${{ inputs.enable_chat && secrets.CHAT_SUSPENSIONS_REDIS_READ_TOKEN || '' }}",
          CHAT_REPORT_WEBHOOK_API_KEY:"${{ inputs.enable_chat && secrets.CHAT_REPORT_WEBHOOK_API_KEY || '' }}"});
      }else if(file==='release-dry-run.yml'){
        const render=name==='dry-run-render';
        const expectedSecrets=render
          ? ['RENDER_API_KEY','CHAT_REPORT_WEBHOOK_URL','CHAT_REPORT_WEBHOOK_API_KEY','CHAT_SUSPENSIONS_REDIS_URL','CHAT_SUSPENSIONS_REDIS_READ_TOKEN']
          : ['ANDROID_UPLOAD_KEYSTORE_BASE64','ANDROID_KEYSTORE_PASSWORD','ANDROID_KEY_ALIAS','ANDROID_KEY_PASSWORD','GOOGLE_PLAY_SERVICE_ACCOUNT_JSON'];
        const variables=render?['RENDER_SERVICE_ID','THREEFOLD_API_URL']:['ADMOB_APP_ID','ADS_PRIVACY_URL'];
        assert.equal(job.environment,render?'render-internal':'google-play-internal');
        assert.equal(job.env,undefined);
        assert.deepEqual(job.steps.map(step=>step.uses?.split('@')[0]??step.run),[
          'actions/checkout','actions/setup-node',...(render?[]:['actions/setup-java']),
          `node scripts/release-dry-run.js ${render?'render':'android'}`
        ]);
        assert.doesNotMatch(JSON.stringify(job.steps.slice(0,-1)),/secrets[.\[]/);
        const env=Object.fromEntries([
          ...expectedSecrets.map(key=>[key,'${{ secrets.'+key+' }}']),
          ...variables.map(key=>[key,'${{ vars.'+key+' }}'])
        ]);
        assert.deepEqual(job.steps.at(-1).env,env);
      }else assert.doesNotMatch(JSON.stringify(job),/secrets[.\[]/,`${label}: credentials outside signing job`);
      for(const step of job.steps){
        if(step.run)assert.doesNotMatch(step.run,/\$\{\{/,`${label}: pass inputs via quoted environment variables`);
        if(!step.uses)continue;
        const [action,sha]=step.uses.split('@');
        assert.match(sha||'',/^[a-f0-9]{40}$/,`${label}: immutable action SHA required`);
        assert.equal(sha,pins[action],`${label}: unreviewed action pin`);
        if(action==='actions/checkout'){
          assert.equal(step.with?.ref,'${{ github.sha }}');
          assert.equal(step.with?.['persist-credentials'],false);
          assert.equal(step.with?.repository,undefined);
        }
      }
    }
  }
  assert.ok(workflows['repo-diagnostics.yml'].jobs.diagnostics.steps.every(s=>!s.uses),'Baseline diagnostics must run without external actions');
  const play=workflows['google-play-internal.yml'];
  assert.equal(play.on.workflow_dispatch.inputs.publish.default,false,'Publishing must be opt-in');
  assert.equal(play.on.workflow_dispatch.inputs.deploy_render.default,false,'Render deployment must be opt-in');
  assert.equal(play.on.workflow_dispatch.inputs.enable_chat.default,false,'Chat activation must be opt-in');
  const upload=play.jobs['sign-and-publish'].steps.find(s=>s.uses?.startsWith('r0adkll/upload-google-play@'));
  assert.equal(upload?.if,'inputs.publish');assert.equal(upload?.with?.tracks,'internal');
  const adEnv={ADMOB_APP_ID: "${{ vars.ADMOB_APP_ID || 'ca-app-pub-3940256099942544~3347511713' }}",ADS_PRIVACY_URL:'${{ vars.ADS_PRIVACY_URL }}'};
  const build=workflows['ci-pipeline.yml'].jobs['android-build'];
  for(const job of [build,workflows['ci-pipeline.yml'].jobs['android-emulator-e2e'],play.jobs['sign-and-publish']]){
    for(const [key,value] of Object.entries(adEnv))assert.equal(job.env?.[key],value,'Identical public ad configuration required for build and verification');
  }
  const command=build.steps.find(s=>s.name==='Build Android packages')?.run;
  assert.equal(command,'./gradlew --no-daemon -PversionCode="$ANDROID_VERSION_CODE" -PadsMode=test -PdebugAdsMode=disabled -PadsFamiliesReviewed=false -PadsLiveReviewed=false -PadmobAppId="$ADMOB_APP_ID" -PadsPrivacyUrl="$ADS_PRIVACY_URL" :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest :app:bundleRelease','Internal builds must explicitly use only test ads');
  const configCheck=build.steps.findIndex(s=>s.run==='node scripts/internal-ads.js > "$RUNNER_TEMP/internal-ads.json"');
  assert.ok(configCheck>=0&&configCheck<build.steps.findIndex(s=>s.name==='Build Android packages'),'Validate public inputs before Gradle');
  const nativeCheck=build.steps.findIndex(s=>s.run==='python3 scripts/check-internal-ads.py --config "$RUNNER_TEMP/internal-ads.json" --manifest "$RUNNER_TEMP/release-manifest.xml"');
  assert.ok(nativeCheck>configCheck&&nativeCheck<build.steps.findIndex(s=>s.run==='node scripts/android-artifacts.js'),'Verify native test profile before artifact upload');
  assert.ok(workflows['ci-pipeline.yml'].jobs['build-and-unit-tests'].steps.some(s=>s.run==='npm run check'));
  return total;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{const n=checkPolicy(await readWorkflows(),await readPins());console.log(`Workflow policy PASS: ${n} owner-only jobs; adversarial contexts denied.`);}
  catch(error){console.error(error.message);process.exitCode=1;}
}
