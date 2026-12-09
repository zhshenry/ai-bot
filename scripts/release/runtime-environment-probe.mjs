import {execFile} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const names=new Set(['PATH','PATHEXT','COMSPEC','SYSTEMROOT','WINDIR','SYSTEMDRIVE','HOME','USERPROFILE','HOMEDRIVE','HOMEPATH','APPDATA','LOCALAPPDATA','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)','TEMP','TMP','USERNAME','USERDOMAIN','COMPUTERNAME','LANG','LC_ALL','HTTP_PROXY','HTTPS_PROXY','NO_PROXY','ALL_PROXY','SSL_CERT_FILE','SSL_CERT_DIR','CURL_CA_BUNDLE']);
const filtered=Object.fromEntries(Object.entries(process.env).filter(([key])=>names.has(key.toUpperCase())));
const isolated=mkdtempSync(join(tmpdir(),'aibot-runtime-environment-'));
const query=String.raw`
$ErrorActionPreference = 'Stop'
$probe = [Diagnostics.Stopwatch]::StartNew()
[Console]::Error.WriteLine('begin ' + $probe.ElapsedMilliseconds)
IMPORT
[Console]::Error.WriteLine('before-command-lookup ' + $probe.ElapsedMilliseconds)
$command = Get-Command CimCmdlets\Get-CimInstance
[Console]::Error.WriteLine('before-query ' + $probe.ElapsedMilliseconds)
$rows = @(& $command Win32_Process -Filter "Name='weclaw-opencode.exe'")
[Console]::Error.WriteLine('after-query ' + $probe.ElapsedMilliseconds)
[Console]::Out.WriteLine($rows.Count)
`;
const cases=process.env.AI_BOT_RUNTIME_PROBE_ROUND==='4'?[
 ['filtered-with-module-path',{...filtered,PSModulePath:process.env.PSModulePath},false],
 ['filtered-with-os-identity',{...filtered,OS:process.env.OS,PROCESSOR_ARCHITECTURE:process.env.PROCESSOR_ARCHITECTURE,NUMBER_OF_PROCESSORS:process.env.NUMBER_OF_PROCESSORS},false],
 ['filtered-with-both',{...filtered,PSModulePath:process.env.PSModulePath,OS:process.env.OS,PROCESSOR_ARCHITECTURE:process.env.PROCESSOR_ARCHITECTURE,NUMBER_OF_PROCESSORS:process.env.NUMBER_OF_PROCESSORS},false],
]:[
 ['full-real-home',process.env,false],
 ['filtered-real-home',filtered,false],
 ['filtered-isolated-home',{...filtered,HOME:isolated,USERPROFILE:isolated},false],
 ['explicit-system-module-isolated-home',{...filtered,HOME:isolated,USERPROFILE:isolated},true],
];
for(const [name,env,explicit] of cases){
 const script=query.replace('IMPORT',explicit?String.raw`Import-Module ([IO.Path]::Combine($PSHOME, 'Modules', 'CimCmdlets', 'CimCmdlets.psd1'))`:''),started=Date.now();
 const result=await new Promise(resolve=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{env,windowsHide:true,timeout:30000,maxBuffer:65536},(error,stdout,stderr)=>resolve({name,elapsedMs:Date.now()-started,code:error?.code??0,signal:error?.signal,killed:error?.killed,stdout,stderr})));
 console.log(JSON.stringify(result));
}
