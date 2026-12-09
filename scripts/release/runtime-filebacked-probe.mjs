import {readFileSync,existsSync} from 'node:fs';
import {command} from './runner-io.mjs';
const root=process.cwd(),log=root+'/.aibot-scratch/verify-evidence/runtime-filebacked/result.log';
console.log('lifecycle-environment',JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(PSModulePath|WinPSModulePath|SystemRoot|OS|PROCESSOR_ARCHITECTURE)$/i.test(key)))));
try { await command(root,['pnpm','exec','vitest','run','server/native-office/weclaw-runtime.test.ts','server/native-office/connections.test.ts'],log); }
catch(error){console.error(error.message);process.exitCode=1;}
finally {if(existsSync(log))console.log(readFileSync(log,'utf8'));}
