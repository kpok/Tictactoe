import test from 'node:test';
import assert from 'node:assert/strict';
import { readAdsBuildProfile } from '../scripts/android-build-config.js';

const buildConfig=mode=>`public static final String ADS_MODE = "${mode}";`;

test('reads the actual release and debug ad modes from generated BuildConfig',()=>{
  assert.deepEqual(readAdsBuildProfile(buildConfig('test'),buildConfig('disabled')),{mode:'test',debugMode:'disabled'});
  assert.deepEqual(readAdsBuildProfile(buildConfig('disabled'),buildConfig('disabled')),{mode:'disabled',debugMode:'disabled'});
  assert.deepEqual(readAdsBuildProfile(buildConfig('live'),buildConfig('test')),{mode:'live',debugMode:'test'});
});

test('rejects missing, duplicate, malformed, and unsupported generated ad modes',()=>{
  assert.throws(()=>readAdsBuildProfile('',buildConfig('disabled')),/release BuildConfig/);
  assert.throws(()=>readAdsBuildProfile('public static final String ADS_MODE = test;',buildConfig('disabled')),/exactly one/);
  assert.throws(()=>readAdsBuildProfile(buildConfig('test')+'\n'+buildConfig('test'),buildConfig('disabled')),/exactly one/);
  assert.throws(()=>readAdsBuildProfile(buildConfig('unknown'),buildConfig('disabled')),/invalid/);
  assert.throws(()=>readAdsBuildProfile(null,buildConfig('disabled')),/must be text/);
});
