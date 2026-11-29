const validModes=new Set(['disabled','test','live']);
function parseMode(source,variant){
  if(typeof source!=='string')throw new TypeError(`Generated ${variant} BuildConfig must be text`);
  const matches=[...source.matchAll(/^[ ]*public static final String ADS_MODE = "([a-z]+)";[ ]*$/gm)];
  if(matches.length!==1)throw new Error(`Generated ${variant} BuildConfig must contain exactly one ADS_MODE string`);
  const mode=matches[0][1];
  if(!validModes.has(mode))throw new Error(`Generated ${variant} ADS_MODE is invalid`);
  return mode;
}
export function readAdsBuildProfile(releaseConfig,debugConfig){
  return {mode:parseMode(releaseConfig,'release'),debugMode:parseMode(debugConfig,'debug')};
}
