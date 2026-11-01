const fs=require('fs'),crypto=require('crypto'),assert=require('assert/strict'),ts=require('typescript');
const {initializeApp,deleteApp}=require('firebase/app');
const {getAuth,createUserWithEmailAndPassword,deleteUser}=require('firebase/auth');
const {getFirestore,doc,setDoc,getDoc,getDocs,collection,updateDoc,serverTimestamp,deleteDoc,terminate}=require('firebase/firestore');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,file);
const {toggleLike}=require('../src/lib/social-actions.ts');
const projectId='studio-9388897099-862fb';
const configText=fs.readFileSync('src/firebase/config.ts','utf8');
const apiKey=configText.match(/"apiKey":\s*"([^"]+)"/)[1];
const suffix=crypto.randomBytes(6).toString('hex'),postId='like-check-'+suffix;
const apps=[],users=[],databases=[];
(async()=>{
 const cli=require('firebase-tools/lib/auth'),account=cli.getGlobalDefaultAccount(),token=await cli.getAccessToken(account.tokens.refresh_token,[]);
 const headers={Authorization:'Bearer '+token.access_token};
 try{
 for(let i=0;i<3;i++){const app=initializeApp({projectId,apiKey},'like-check-'+i);apps.push(app);databases.push(getFirestore(app));if(i<2){const result=await createUserWithEmailAndPassword(getAuth(app),'yml-check-'+suffix+'-'+i+'@example.test',crypto.randomBytes(18).toString('hex'));users.push(result.user);await setDoc(doc(databases[i],'users',result.user.uid),{id:result.user.uid,username:'verification_test',showLikesPublicly:false});}}
 const [owner,liker,guest]=databases,uid=users[1].uid;
 await setDoc(doc(owner,'posts',postId),{userId:users[0].uid,content:'Temporary automated like privacy verification',createdAt:serverTimestamp(),likesCount:0,visibility:"public"});
 await toggleLike(liker,uid,postId);
 assert.equal((await getDoc(doc(guest,'posts',postId))).data().likesCount,1);
 assert.equal((await getDocs(collection(liker,'users',uid,'likes'))).size,1);
 await assert.rejects(getDocs(collection(owner,'users',uid,'likes')),e=>e.code==='permission-denied');
 await assert.rejects(getDocs(collection(guest,'users',uid,'likes')),e=>e.code==='permission-denied');
 await updateDoc(doc(liker,'users',uid),{showLikesPublicly:true});
 assert.equal((await getDocs(collection(guest,'users',uid,'likes'))).size,1);
 await updateDoc(doc(liker,'users',uid),{showLikesPublicly:false});
 assert.equal((await getDocs(collection(liker,'users',uid,'likes'))).size,1);
 assert.equal((await getDoc(doc(guest,'posts',postId))).data().likesCount,1);
 await assert.rejects(getDocs(collection(guest,'users',uid,'likes')),e=>e.code==='permission-denied');
 await toggleLike(liker,uid,postId);
 assert.equal((await getDoc(doc(guest,'posts',postId))).data().likesCount,0);
 assert.equal((await getDocs(collection(liker,'users',uid,'likes'))).size,0);
 await setDoc(doc(liker,'posts',postId,'comments','picture'),{postId,userId:uid,content:'',mediaType:'image',mediaUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=',createdAt:serverTimestamp()});
 await setDoc(doc(liker,'posts',postId,'comments','gif'),{postId,userId:uid,content:'',mediaType:'gif',mediaUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',createdAt:serverTimestamp()});
 assert.equal((await getDoc(doc(guest,'posts',postId,'comments','picture'))).data().mediaType,'image');
 assert.equal((await getDoc(doc(guest,'posts',postId,'comments','gif'))).data().mediaType,'gif');
 const {setPostsPublic}=require('../src/lib/post-privacy.ts');
 await setPostsPublic(owner,users[0].uid,false);
 await assert.rejects(getDoc(doc(guest,'posts',postId)),e=>e.code==='permission-denied');
 await assert.rejects(getDocs(collection(guest,'posts',postId,'comments')),e=>e.code==='permission-denied');
 assert.equal((await getDoc(doc(owner,'posts',postId))).exists(),true);
 await setPostsPublic(owner,users[0].uid,true);
 assert.equal((await getDoc(doc(guest,'posts',postId))).exists(),true);
 console.log('PASS: production comments with images/GIFs, private/public posts, owner access, and unchanged likes privacy/counts.');
 }finally{
 const paths=['posts/'+postId+'/comments/picture','posts/'+postId+'/comments/gif','posts/'+postId,...users.flatMap(u=>['posts/'+postId+'/likes/'+u.uid,'users/'+u.uid+'/likes/'+postId,'users/'+u.uid])];
 for(const path of paths){const r=await fetch('https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/(default)/documents/'+path,{method:'DELETE',headers});if(!r.ok&&r.status!==404)throw Error('Test cleanup failed '+r.status);}
 for(const user of users)await deleteUser(user);
 for(const db of databases)await terminate(db);
 for(const app of apps)await deleteApp(app);
 console.log('Temporary test accounts and documents removed.');
 }
})().catch(e=>{console.error(e.code||e.message);process.exitCode=1;});
