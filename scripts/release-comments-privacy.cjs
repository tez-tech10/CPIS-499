const fs = require('fs');
const {execFileSync} = require('child_process');
const auth = require('firebase-tools/lib/auth');
const project = 'studio-9388897099-862fb';
const root = 'projects/'+project+'/databases/(default)/documents';
(async()=>{
 const account = auth.getGlobalDefaultAccount();
 const token = await auth.getAccessToken(account.tokens.refresh_token, []);
 const headers = {Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'};
 async function api(url, method='GET', body) {
  const response = await fetch(url,{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
  const data = await response.json();
  if (!response.ok) throw new Error('API '+response.status+': '+(data.error?.message||'Request failed'));
  return data;
 }
 const rulesBase='https://firebaserules.googleapis.com/v1/projects/'+project;
 const oldRelease=await api(rulesBase+'/releases/cloud.firestore');
 const oldRules=await api('https://firebaserules.googleapis.com/v1/'+oldRelease.rulesetName);
 fs.mkdirSync('.firebase/comments-privacy-release',{recursive:true});
 fs.writeFileSync('.firebase/comments-privacy-release/rules-before.json',JSON.stringify(oldRules,null,2));
 const source=oldRules.source.files.find(file=>file.name==='firestore.rules')||oldRules.source.files[0];
 const maintenance=source.content.replace(/(allow\s+[^:]+:\s*if\s+)([\s\S]*?);/g,(_,prefix,condition)=>prefix+"request.method in ['get', 'list'] && ("+condition+");");
 const current=fs.readFileSync('firestore.rules','utf8');
 async function compile(content){return api(rulesBase+'/rulesets','POST',{source:{files:[{name:'firestore.rules',content}]}});}
 async function release(name){return api(rulesBase+'/releases/cloud.firestore','PATCH',{release:{name:'projects/'+project+'/releases/cloud.firestore',rulesetName:name}});}
 const finalRules=await compile(current);
 const maintenanceRules=await compile(maintenance);
 console.log(JSON.stringify({stage:'compiled',finalRules:finalRules.name,maintenanceRules:maintenanceRules.name}));
 fs.writeFileSync('.firebase/comments-privacy-release/prepared.json',JSON.stringify({old:oldRelease.rulesetName,final:finalRules.name,maintenance:maintenanceRules.name}));
 if(!process.argv.includes('--apply'))return;
 let frozen=false, completed=false;
 try {
  await release(maintenanceRules.name);frozen=true;
  console.log('Maintenance rules published; allowing existing clients to receive the write lock.');
  await new Promise(resolve=>setTimeout(resolve,65000));
  execFileSync(process.execPath,['scripts/backup-production.cjs'],{stdio:'inherit'});
  const folders=fs.readdirSync('.firebase/production-backups').sort();
  const backup=JSON.parse(fs.readFileSync('.firebase/production-backups/'+folders.at(-1)+'/firestore.json','utf8'));
  const documents=backup.documents.filter(d=>d.fields);
  const posts=documents.filter(d=>/^posts\/[^/]+$/.test(d.name.split('/documents/')[1]));
  let migratedLikes=0;
  for(const post of posts){
   const postId=post.name.split('/').at(-1);
   const likes=documents.filter(d=>d.name.startsWith(post.name+'/likes/')&&d.name.slice((post.name+'/likes/').length).indexOf('/')<0);
   const owner=documents.find(d=>d.name===root+'/users/'+post.fields.userId.stringValue);
   const visibility=post.fields.visibility || {stringValue:owner?.fields.showPostsPublicly?.booleanValue===false?'private':'public'};
   const writes=[{update:{name:post.name,fields:{likesCount:{integerValue:String(likes.length)},visibility}},updateMask:{fieldPaths:['likesCount','visibility']}}];
   for(const like of likes){
    const uid=like.name.split('/').at(-1);
    writes.push({update:{name:root+'/users/'+uid+'/likes/'+postId,fields:{userId:{stringValue:uid},postId:{stringValue:postId},createdAt:like.fields.createdAt||{timestampValue:'1970-01-01T00:00:00Z'}}}});
    migratedLikes++;
   }
   for(let index=0;index<writes.length;index+=400)await api('https://firestore.googleapis.com/v1/'+root+':commit','POST',{writes:writes.slice(index,index+400)});
  }
  await release(finalRules.name);completed=true;
  const result={stage:'complete',posts:posts.length,likes:migratedLikes,ruleset:finalRules.name,finishedAt:new Date().toISOString()};
  fs.writeFileSync('.firebase/comments-privacy-release/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{
  if(frozen&&!completed){await release(oldRelease.rulesetName);console.log('Previous rules restored after incomplete migration. Backup retained.');}
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
