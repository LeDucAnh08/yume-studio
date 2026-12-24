const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const mysql=require('mysql2/promise');
const express=require('express');
const jwt=require('jsonwebtoken');
const sharp=require('sharp');
require('ts-node/register/transpile-only');
const db=require('../src/mysql/database');
const {applyFreshSchema,upgradeEmailSchema}=require('../src/mysql/migrations');
const {albumRoutes,sharedAlbumRoutes}=require('../src/modules/albums/albums.routes');
const {executeAlbumCommand,publishDriveDelivery}=require('../src/modules/albums/albums.service');
const {deliveryRoutes}=require('../src/modules/albums/deliveries.routes');
const {sqlError}=require('../src/mysql/http');
const jobs=require('../src/modules/jobs/jobs.service');
const root=path.resolve(__dirname,'../..');
const database='studio_mysql_test_'+crypto.randomBytes(8).toString('hex');
const media=path.join(root,'.workflow-tools/mysql-test-media',database);
let connection,server,base,users,orders;
const image=(id,name)=>({id,name,mimeType:'image/jpeg',version:'1',checksum:'fixed-checksum-'+id,size:100,width:2,height:2,folderId:'folder_123456789'});
const source={folders:[{id:'folder_123456789',name:'Test'}],images:[image('photo_123456789','A.jpg'),image('photo_234567890','B.jpg')],skipped:[]};
before(async()=>{
  const state=JSON.parse(fs.readFileSync(path.join(root,'.workflow-tools/mysql-local/instance.json'),'utf8'));assert.equal(state.kind,'studio-project-mysql-local');assert.equal(state.root,root);assert.match(database,/^studio_mysql_test_[a-f0-9]{16}$/);
  const ca=fs.readFileSync(path.join(root,'.workflow-tools/mysql-local/data/ca.pem'),'utf8');
  connection=await mysql.createConnection({host:'127.0.0.1',port:state.port,user:'root',password:state.rootPassword,ssl:{ca,rejectUnauthorized:true}});
  await connection.query('CREATE DATABASE `'+database+'` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');await connection.changeUser({database});await applyFreshSchema(new db.SqlUnit(connection));
  Object.assign(process.env,{MYSQL_HOST:'127.0.0.1',MYSQL_PORT:String(state.port),MYSQL_DATABASE:database,MYSQL_USER:'root',MYSQL_PASSWORD:state.rootPassword,MYSQL_SSL:'true',MYSQL_SSL_CA:ca,JWT_SECRET:'mysql-album-test-secret-32-characters',PRIVATE_DELIVERY_DIR:media,EMAIL_ENABLED:'false',SEPAY_ENABLED:'false'});await db.initializeSql();
  ({users,orders}=await db.transaction(async u=>{
    const now=new Date(),later=new Date(+now+3600000),add=async(name,role)=>{const id=await u.insert('users',{username:name,password_hash:'unused',role_id:role,is_active:1,created_at:now,updated_at:now});return {_id:id,sqlId:id,username:name,roles:[role],isActive:true};};
    const users={admin:await add('album.admin',1),owner:await add('album.owner',6),other:await add('album.other',6),photo:await add('album.photographer',3)};
    const pkg=await u.insert('yearbook_packages',{name:'Album test',price_per_member:1000,created_at:now,updated_at:now});
    const concept=await u.insert('concepts',{name:'Album test',price:1000,duration_minutes:60,max_people:2,retouch_quota:2,extra_photo_price:10,created_at:now,updated_at:now});
    const orders={};for(const service of ['yearbook','concept']){const id=await u.insert('orders',{service_type:service,client_id:users.owner.sqlId,created_at:now,updated_at:now});orders[service]=id;if(service==='yearbook') await u.insert('yearbook_orders',{order_id:id,package_id:pkg,package_snapshot:'{}',intake_students_snapshot:'[]',members_count:2,requested_start_at:now,requested_end_at:later,location:'Test',intake_status:'approved',lifecycle:'editing',delivery_version:0});else await u.insert('concept_orders',{order_id:id,concept_id:concept,snapshot:JSON.stringify({name:'Test concept',retouchQuota:2,extraPhotoPrice:10}),people:1,start_at:now,end_at:later,original_start_at:now,status:'shot',reservation_expires_at:now,wardrobe_status:'pending'});await u.insert('payment_requests',{order_id:id,kind:'balance',reference:'balance-'+id,amount:1000,status:'paid',created_at:now});await u.insert('order_crew',{order_id:id,user_id:users.photo.sqlId,role:'photographer',phase:'assigned'});}return {users,orders};
  }));
  const app=express();app.use(express.json());for(const service of ['yearbook','concept']){app.use('/'+service+'/:id/album',albumRoutes(service));app.use('/'+service+'/:id/delivery',deliveryRoutes(service));app.use('/public/'+service+'/:publicId',sharedAlbumRoutes(service));}app.use(sqlError);server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}await db.closeSql();if(connection){assert.match(database,/^studio_mysql_test_[a-f0-9]{16}$/);await connection.query('DROP DATABASE `'+database+'`');await connection.end();}assert.equal(path.dirname(media),path.join(root,'.workflow-tools/mysql-test-media'));if(fs.existsSync(media)) fs.rmSync(media,{recursive:true});});
const token=user=>jwt.sign({id:user._id},process.env.JWT_SECRET);
async function call(route,user=users.owner,body,headers={},method=body ? 'POST' : 'GET'){const r=await fetch(base+route,{method,headers:{...(user ? {Authorization:'Bearer '+token(user)} : {}),...(body ? {'Content-Type':'application/json'} : {}),...headers},...(body ? {body:JSON.stringify(body)} : {})});return {status:r.status,body:await r.json()};}
const command=(service,operation,body,key='test-command-'+crypto.randomBytes(8).toString('hex'),user=users.admin,src)=>executeAlbumCommand(service,orders[service],user,operation,body,key,src);
test('yearbook selections retain identity on sync, immutable ordered round, command replay and version conflicts',async()=>{
  const otherSource={folders:[{id:'folder_other_1234',name:'Khác'}],images:[image('photo_other_12345','C.jpg')],skipped:[]};
  let a=await command('yearbook','configure',{title:'Kỉ yếu',limit:2,folders:['other'],expectedVersion:0},'configure-command-0000',users.admin,otherSource);assert.equal(a.version,1);assert.equal(a.photos.length,1);
  a=await command('yearbook','configure',{title:'Kỉ yếu',limit:2,folders:['test'],expectedVersion:1},'configure-command-0001',users.admin,source);assert.equal(a.version,2);assert.equal(a.photos.length,2);
  const dbPhotosAfterSwitch=await db.readSql(u=>u.rows('SELECT p.* FROM album_photos p JOIN albums al ON al.id=p.album_id WHERE al.order_id=? AND p.version=0',[orders.yearbook]));
  assert.deepEqual(dbPhotosAfterSwitch.map(p=>p.drive_id).sort(),['photo_123456789','photo_234567890']);
  a=await command('yearbook','publish',{expectedVersion:2});const photo=a.photos[0].id;
  await assert.rejects(command('yearbook','configure',{title:'Kỉ yếu',limit:2,folders:['other'],expectedVersion:3},undefined,users.admin,otherSource),e=>e.status===409);
  await assert.rejects(command('yearbook','sync',{folders:['other'],expectedVersion:3},undefined,users.admin,otherSource),e=>e.status===409);
  a=await command('yearbook','photo',{expectedVersion:3,photoId:photo,selected:true,note:'Giữ ghi chú'},'select-command-0001',users.owner);
  const again=await command('yearbook','photo',{expectedVersion:3,photoId:photo,selected:true,note:'Giữ ghi chú'},'select-command-0001',users.owner);assert.equal(again.version,4);
  await assert.rejects(command('yearbook','photo',{expectedVersion:3,photoId:photo,selected:false},'select-command-0001',users.owner),e=>e.status===409);
  await assert.rejects(command('yearbook','close',{expectedVersion:2}),e=>e.status===409);
  a=await command('yearbook','sync',{expectedVersion:4},undefined,users.admin,source);assert.equal(a.photos[0].id,photo);assert.equal(a.photos[0].note,'Giữ ghi chú');
  a=await command('yearbook','finalize',{expectedVersion:5},undefined,users.owner);assert.equal(a.status,'closed');
  const rows=await db.readSql(u=>u.rows('SELECT s.* FROM album_selections s JOIN album_selection_rounds r ON r.id=s.round_id JOIN albums a ON a.id=r.album_id WHERE a.order_id=?',[orders.yearbook]));assert.equal(rows.length,1);assert.equal(rows[0].name_snapshot,'A.jpg');assert.equal(rows[0].note,'Giữ ghi chú');
  const denied=await call('/yearbook/'+orders.yearbook+'/album',users.other);assert.equal(denied.status,404);
});
test('authenticated token sharing cannot reveal draft retouch or enable concept guest mutations/downloads',async()=>{
  let a=await command('concept','sync',{expectedVersion:0},undefined,users.admin,source);a=await command('concept','publish',{expectedVersion:1});a=await command('concept','share',{expectedVersion:2});
  await assert.rejects(command('concept','sync',{folders:['other'],expectedVersion:3},undefined,users.admin,{folders:[{id:'folder_other_1234',name:'Khác'}],images:[image('photo_other_12345','C.jpg')],skipped:[]}),e=>e.status===409);
  const route='/public/concept/'+a.publicId;
  assert.equal((await call(route,null,undefined,{'X-Album-Token':a.token})).status,401);
  assert.equal((await call(route,users.other)).status,404);
  const shared=await call(route,users.other,undefined,{'X-Album-Token':a.token});assert.equal(shared.status,200);assert.equal(shared.body.data.allowDownload,false);assert.equal(shared.body.data.selections,undefined);assert.equal(shared.body.data.paidRequests,undefined);assert.equal(shared.body.data.photos[0].selected,undefined);
  assert.equal((await call(route+'/photo',users.other,{expectedVersion:3},{'X-Album-Token':a.token})).status,404);
  a=await command('concept','delivery-sync',{expectedVersion:3},undefined,users.admin,{...source,images:[image('draft_123456789','retouch.jpg')]});
  const draft=a.photos.find(p=>p.version===-1);assert.ok(draft);
  assert.equal((await call('/concept/'+orders.concept+'/album/photos/'+draft.id,users.owner)).status,404);
  assert.equal((await call(route+'/photos/'+draft.id,users.other,undefined,{'X-Album-Token':a.token})).status,404);
});
test('private upload stores legacy-compatible file alias; wrong owner/actor retries rejected; publication is immutable',async()=>{
  const bytes=await sharp({create:{width:2,height:2,channels:3,background:'#abcdef'}}).png().toBuffer();
  const form=()=>{const f=new FormData();f.append('photo',new Blob([bytes],{type:'image/png'}),'test.png');return f;};
  const route='/concept/'+orders.concept+'/delivery/photos',headers={Authorization:'Bearer '+token(users.admin),'Idempotency-Key':'upload-command-0001'};
  const first=await fetch(base+route,{method:'POST',headers,body:form()});assert.equal(first.status,201);const uploaded=(await first.json()).data;assert.match(uploaded.id,/^[a-f0-9]{24}$/);assert.ok(fs.existsSync(path.join(media,uploaded.id+'.jpg')));
  const replay=await fetch(base+route,{method:'POST',headers,body:form()});assert.equal(replay.status,200);assert.equal((await replay.json()).data.id,uploaded.id);
  const wrong=await fetch(base+route,{method:'POST',headers:{...headers,Authorization:'Bearer '+token(users.photo)},body:form()});assert.equal(wrong.status,409);
  assert.equal((await call(route+'/'+uploaded.id,users.owner)).status,404);
  const before=await call('/concept/'+orders.concept+'/album',users.admin);
  const delivered=await command('concept','deliver',{expectedVersion:before.body.data.version,deliveryPhotoIds:[uploaded.id]});assert.equal(delivered.deliveryVersion,1);assert.equal(delivered.status,'delivered');
  assert.equal((await call(route+'/'+uploaded.id,users.admin,undefined,{},'DELETE')).status,409);
  const loaded=await fetch(base+route+'/'+uploaded.id,{headers:{Authorization:'Bearer '+token(users.owner)}});assert.equal(loaded.status,200);assert.match(loaded.headers.get('content-type'),/image\/jpeg/);
});
test('concept feedback version/source isolation and free revision resolution preserve publication snapshot',async()=>{
  let a=(await call('/concept/'+orders.concept+'/album',users.owner)).body.data;const photo=a.photos.find(p=>p.source==='local');
  await assert.rejects(command('concept','feedback',{expectedVersion:a.version,deliveryVersion:0,items:[{photoId:photo.id,note:'Sai bản'}]},undefined,users.owner),e=>e.status===409);
  a=await command('concept','feedback',{expectedVersion:a.version,deliveryVersion:1,items:[{photoId:photo.id,note:'Sửa sáng'},{photoId:'general',note:'Giữ màu tự nhiên'}]},undefined,users.owner);assert.equal(a.status,'revising');assert.equal(a.feedbackRounds.length,1);assert.equal(a.feedbackRounds[0].items.length,2);
  await assert.rejects(command('concept','deliver',{expectedVersion:a.version,deliveryPhotoIds:[photo.id]}),e=>e.status===409);
  for(const item of a.feedbackRounds[0].items) a=await command('concept','resolve',{expectedVersion:a.version,roundId:a.feedbackRounds[0].id,photoId:item.photoId,resolved:true});
  a=await command('concept','deliver',{expectedVersion:a.version,deliveryPhotoIds:[photo.id]});assert.equal(a.deliveryVersion,2);
  const rows=await db.readSql(u=>u.rows('SELECT d.version,i.uploaded_file_id FROM deliveries d JOIN delivery_items i ON i.delivery_id=d.id WHERE d.order_id=? ORDER BY d.version',[orders.concept]));assert.deepEqual(rows.map(r=>r.version),[1,2]);assert.equal(rows[0].uploaded_file_id,rows[1].uploaded_file_id);
});
test('yearbook delivery rejects per-photo feedback for customer and crew without changing saved notes', async () => {
  await db.transaction(async u => {
    const a = await u.one('SELECT * FROM albums WHERE order_id=?', [orders.yearbook]);
    await u.update('albums', 'id', a.id, {status:'closed'});
    await publishDriveDelivery(u, orders.yearbook, a.version, 1, users.admin.sqlId, false, source);
    await u.update('yearbook_orders', 'order_id', orders.yearbook, {lifecycle:'delivered',delivery_version:1});
  });
  const before = (await call('/yearbook/'+orders.yearbook+'/album',users.owner)).body.data;
  assert.equal(before.canCommentDelivery,false);
  const photo = before.photos.find(p=>p.deliveryVersion===1); assert.ok(photo);
  for (const actor of [users.owner, users.photo, users.admin]) {
    const response = await call('/yearbook/'+orders.yearbook+'/album/photo',actor,{expectedVersion:before.version,photoId:photo.id,note:'Per-photo note'}, {'Idempotency-Key':'blocked-photo-feedback-'+actor.sqlId});
    assert.equal(response.status,actor===users.owner ? 409 : 403);
    if(actor===users.owner) assert.match(response.body.message,/phản hồi chung/);
  }
  const after = (await call('/yearbook/'+orders.yearbook+'/album',users.owner)).body.data;
  assert.equal(after.version,before.version);
  assert.equal(after.photos.find(p=>p.id===photo.id).note,'');
  assert.equal(after.photos.find(p=>p.deliveryVersion===0&&p.selected).note,'Giữ ghi chú');
  await db.transaction(u=>u.update('yearbook_orders','order_id',orders.yearbook,{lifecycle:'editing',delivery_version:0}));
});

const {test:jobTest}=require('node:test');
test('concept photographer delivery queues one email per committed immutable version',async()=>{
  await db.readSql(upgradeEmailSchema);
  await db.readSql(upgradeEmailSchema);
  await db.transaction(u=>u.update('users','id',users.owner.sqlId,{email:'owner@example.test',email_verified_at:new Date()}));
  Object.assign(process.env,{EMAIL_ENABLED:'true',EMAIL_MODE:'test',EMAIL_FROM:'Studio <notify@example.test>',EMAIL_PUBLIC_URL:'http://localhost:4001',NODE_ENV:'test'});
  try {
    const file=await db.readSql(async u=>{
      const row=await u.one('SELECT i.uploaded_file_id FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE d.order_id=? AND i.uploaded_file_id IS NOT NULL LIMIT 1',[orders.concept]);
      return u.external('uploaded_delivery_files',row.uploaded_file_id);
    });
    const album=(await call('/concept/'+orders.concept+'/album',users.photo)).body.data;
    const body={expectedVersion:album.version,deliveryPhotoIds:[file]};
    const delivered=await command('concept','deliver',body,'email-delivery-concept-1',users.photo);
    await command('concept','deliver',body,'email-delivery-concept-1',users.photo);
    let rows=await db.readSql(u=>u.rows("SELECT * FROM email_outbox WHERE order_id=? AND kind='photos_delivered'",[orders.concept]));
    assert.equal(rows.length,1);
    const payload=db.readJson(rows[0].payload,{});
    assert.equal(payload.deliveryVersion,delivered.deliveryVersion);
    assert.deepEqual(payload.message.to,['owner@example.test']);
    assert.match(payload.message.text,new RegExp('/account/concept-orders/'+orders.concept+'/delivery'));
    assert.doesNotMatch(payload.message.text,/token=|drive.google/);
    await assert.rejects(command('concept','deliver',{expectedVersion:delivered.version,deliveryPhotoIds:[file]},'email-delivery-wrong-owner',users.other),e=>e.status===404||e.status===403);
    rows=await db.readSql(u=>u.rows("SELECT id FROM email_outbox WHERE order_id=?",[orders.concept]));
    assert.equal(rows.length,1);
  } finally {process.env.EMAIL_ENABLED='false';}
});
jobTest('SQL durable album operation commits snapshot/success together and rechecks revoked actor',async()=>{
  Object.assign(process.env,{BACKGROUND_JOBS_MODE:'bullmq',REDIS_URL:'redis://127.0.0.1:6386'});await jobs.initializeSqlRuntime();
  const closed=await db.readSql(u=>u.one('SELECT version FROM albums WHERE order_id=?',[orders.yearbook]));await command('yearbook','reopen',{expectedVersion:closed.version});
  const before=await db.readSql(u=>u.one('SELECT version FROM albums WHERE order_id=?',[orders.yearbook]));
  const op=await jobs.submitSqlAlbumOperation('yearbook',orders.yearbook,users.admin,'sync',{expectedVersion:before.version},'durable-album-test-0001');
  await jobs.executeSqlAlbumOperation(op.id,source);
  const done=await db.readSql(u=>u.one('SELECT status,active,message FROM background_operations WHERE id=?',[op.id]));assert.equal(done.status,'succeeded',done.message);assert.equal(Number(done.active),0);
  const version=await db.readSql(u=>u.one('SELECT version FROM albums WHERE order_id=?',[orders.yearbook]));assert.equal(version.version,before.version+1);
  assert.equal(await jobs.executeSqlAlbumOperation(op.id,source),'idle');
  const denied=await jobs.submitSqlAlbumOperation('yearbook',orders.yearbook,users.admin,'sync',{expectedVersion:version.version},'durable-album-test-0002');
  await db.transaction(u=>u.update('users','id',users.admin.sqlId,{role_id:6}));await jobs.executeSqlAlbumOperation(denied.id,source);
  const failed=await db.readSql(u=>u.one('SELECT status,active FROM background_operations WHERE id=?',[denied.id]));assert.equal(failed.status,'failed');assert.equal(Number(failed.active),0);
  const unchanged=await db.readSql(u=>u.one('SELECT version FROM albums WHERE order_id=?',[orders.yearbook]));assert.equal(unchanged.version,version.version);
});
jobTest('real BullMQ dispatch on isolated Redis 6386 completes the durable SQL operation',async()=>{
  const {Worker}=require('bullmq'),settings=JSON.parse(fs.readFileSync(path.join(root,'.workflow-tools/background-jobs/redis-test.json'),'utf8'));
  assert.equal(settings.port,6386);assert.equal(new URL(settings.url).hostname,'127.0.0.1');process.env.REDIS_URL=settings.url;
  const config=jobs.sqlJobConfig();assert.match(database,/^studio_mysql_test_[a-f0-9]{16}$/);assert.equal(config.namespace,'studio:mysql:'+db.sqlIdentity().fingerprint);
  const redis=jobs.sqlRedis(true),queue=jobs.sqlQueue('album-sync');let worker;
  try{
    assert.equal(await redis.ping(),'PONG');
    const current=await db.readSql(u=>u.one('SELECT version FROM albums WHERE order_id=?',[orders.yearbook]));
    const operation=await jobs.submitSqlAlbumOperation('yearbook',orders.yearbook,users.photo,'sync',{expectedVersion:current.version},'actual-bullmq-operation-0001');
    worker=new Worker('album-sync',async job=>{assert.equal(job.data.schemaVersion,2);assert.equal(job.data.namespace,config.namespace);return jobs.executeSqlAlbumOperation(job.data.operationId,source);},{connection:redis,prefix:config.namespace,concurrency:1});
    worker.on('error',()=>{});await worker.waitUntilReady();
    const done=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('SQL BullMQ completion timed out')),15000);worker.once('completed',()=>{clearTimeout(timer);resolve();});worker.once('failed',(_job,error)=>{clearTimeout(timer);reject(error);});});
    await jobs.dispatchSqlOperations();await done;
    const stored=await db.readSql(u=>u.one('SELECT status,active FROM background_operations WHERE id=?',[operation.id]));assert.equal(stored.status,'succeeded');assert.equal(Number(stored.active),0);
    assert.equal((await db.readSql(u=>u.one('SELECT version FROM albums WHERE order_id=?',[orders.yearbook]))).version,current.version+1);
    const {spawn}=require('node:child_process');
    process.env.EMAIL_ENABLED='true';
    try {await db.transaction(u=>require('../src/modules/notifications/email.service').enqueueOrderStateEmail(u,orders.concept,'order_changed','worker-notice-check','Thay đổi đã có hiệu lực.'));}
    finally {process.env.EMAIL_ENABLED='false';}
    const child=spawn(process.execPath,['dist/workers/main.js'],{cwd:path.join(root,'backend'),env:{...process.env,EMAIL_ENABLED:'true',DB_ENGINE:'mysql',MYSQL_PRIMARY_FINGERPRINT:db.sqlIdentity().fingerprint},windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
    let logs='';child.stdout.on('data',chunk=>{logs+=chunk;});child.stderr.on('data',chunk=>{logs+=chunk;});
    try{
      for(let index=0;index<60;index++){const runtime=await db.readSql(u=>u.one('SELECT worker_pid FROM job_runtime WHERE id=?',['background-jobs']));if(Number(runtime.worker_pid)===child.pid)break;await new Promise(resolve=>setTimeout(resolve,100));}
      assert.equal(Number((await db.readSql(u=>u.one('SELECT worker_pid FROM job_runtime WHERE id=?',['background-jobs']))).worker_pid),child.pid,'Full SQL worker did not heartbeat');
      let email;
      for(let index=0;index<100;index++){
        email=await db.readSql(u=>u.one("SELECT * FROM email_outbox WHERE order_id=? AND kind='photos_delivered'",[orders.concept]));
        if(email.status==='sent')break;
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      assert.equal(email.status,'sent','Full SQL email worker did not dispatch: '+logs);
      assert.match(email.provider_id,/^test-/);
      const queued=await jobs.sqlQueue('email').getJob('mysql-email-'+email.id);
      assert.deepEqual(queued.data,{schemaVersion:2,namespace:config.namespace,emailId:String(email.id)});
      let changed;
      for(let index=0;index<100;index++){
        changed=await db.readSql(u=>u.one("SELECT * FROM email_outbox WHERE order_id=? AND kind='order_changed'",[orders.concept]));
        if(changed.status==='sent')break;
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      assert.equal(changed.status,'sent','Full SQL worker did not dispatch new order notice: '+logs);
      assert.match(changed.provider_id,/^test-/);
      const exited=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('SQL worker shutdown timed out: '+logs)),15000);child.once('exit',code=>{clearTimeout(timer);resolve(code);});});child.send('shutdown');assert.equal(await exited,0,logs);
    }finally{if(child.exitCode===null)child.kill();}
  }finally{await worker?.close();redis.disconnect();assert.equal(config.namespace,'studio:mysql:'+db.sqlIdentity().fingerprint);await queue.obliterate({force:true});await jobs.sqlQueue('maintenance').obliterate({force:true});await jobs.sqlQueue('email').obliterate({force:true});await jobs.closeSqlQueues();}
});
test('cover accepts only album photos and download-policy is an admin boolean switch, both version-checked',async()=>{
  // The durable-operation test demotes the admin to a customer to prove revoked actors are rejected; restore it.
  await db.transaction(u=>u.update('users','id',users.admin.sqlId,{role_id:1}));
  // Versions are read live because earlier tests leave both albums in changed states.
  const load=async(service)=>{const r=await call('/'+service+'/'+orders[service]+'/album',users.admin);assert.equal(r.status,200,JSON.stringify(r.body));return r.body.data;};

  // cover (yearbook): only photos of this album, version-checked, crew only.
  const [first,second]=[source.images[0].id,source.images[1].id];
  let a=await load('yearbook');assert.ok(a.photos.some(p=>p.driveId===first)&&a.photos.some(p=>p.driveId===second));
  const before=a.version;
  a=await command('yearbook','cover',{expectedVersion:before,coverId:second});
  assert.equal(a.coverId,second);assert.equal(a.version,before+1);
  assert.equal((await load('yearbook')).coverId,second);
  await assert.rejects(command('yearbook','cover',{expectedVersion:a.version,coverId:'photo_missing_0001'}),e=>e.status===400);
  await assert.rejects(command('yearbook','cover',{expectedVersion:before,coverId:first}),e=>e.status===409);
  await assert.rejects(command('yearbook','cover',{expectedVersion:a.version,coverId:first},undefined,users.owner),e=>e.status===403);
  a=await load('yearbook');assert.equal(a.coverId,second);assert.equal(a.version,before+1);

  // download-policy (concept: the flag drives guest/ZIP downloads; yearbook albums do not expose it).
  a=await load('concept');const start=a.version;assert.equal(a.allowDownload,true);
  a=await command('concept','download-policy',{expectedVersion:start,allowed:false});
  assert.equal(a.allowDownload,false);assert.equal(a.version,start+1);
  assert.equal((await load('concept')).allowDownload,false);
  await assert.rejects(command('concept','download-policy',{expectedVersion:a.version,allowed:'yes'}),e=>e.status===403);
  await assert.rejects(command('concept','download-policy',{expectedVersion:a.version}),e=>e.status===403);
  await assert.rejects(command('concept','download-policy',{expectedVersion:a.version,allowed:true},undefined,users.owner),e=>e.status===403);
  await assert.rejects(command('concept','download-policy',{expectedVersion:start,allowed:true}),e=>e.status===409);
  assert.equal((await load('concept')).allowDownload,false);
  a=await command('concept','download-policy',{expectedVersion:a.version,allowed:true});
  assert.equal(a.allowDownload,true);assert.equal(a.version,start+2);
});
test('concept publish/reopen enforce order, album and role gates; reopen voids only pending extra payments',async()=>{
  // Admin may have been demoted by an earlier test; this test uses its own concept orders so album state is isolated.
  await db.transaction(u=>u.update('users','id',users.admin.sqlId,{role_id:1}));
  const conceptId=(await db.readSql(u=>u.one('SELECT concept_id FROM concept_orders WHERE order_id=?',[orders.concept]))).concept_id;
  const makeOrder=paid=>db.transaction(async u=>{
    const now=new Date(),later=new Date(+now+3600000);
    const id=await u.insert('orders',{service_type:'concept',client_id:users.owner.sqlId,created_at:now,updated_at:now});
    await u.insert('concept_orders',{order_id:id,concept_id:conceptId,snapshot:JSON.stringify({name:'Test concept',retouchQuota:2,extraPhotoPrice:10}),people:1,start_at:now,end_at:later,original_start_at:now,status:'shot',reservation_expires_at:now,wardrobe_status:'pending'});
    if(paid) await u.insert('payment_requests',{order_id:id,kind:'balance',reference:'balance-'+id,amount:1000,status:'paid',created_at:now});
    await u.insert('order_crew',{order_id:id,user_id:users.photo.sqlId,role:'photographer',phase:'assigned'});
    return id;
  });
  const run=(id,operation,body,user=users.admin,src)=>executeAlbumCommand('concept',id,user,operation,body,'concept-gate-'+crypto.randomBytes(8).toString('hex'),src);
  const album=id=>db.readSql(u=>u.one('SELECT * FROM albums WHERE order_id=?',[id]));
  const setAlbum=(id,values)=>db.transaction(u=>u.execute('UPDATE albums SET '+Object.keys(values).map(k=>k+'=?').join(',')+' WHERE order_id=?',[...Object.values(values),id]));
  const extra=(id,reference)=>db.readSql(u=>u.one("SELECT status FROM payment_requests WHERE order_id=? AND reference=?",[id,reference]));

  // Order whose balance is not paid: staff can build the album but cannot open selection.
  const unpaid=await makeOrder(false);
  let a=await run(unpaid,'sync',{expectedVersion:0},users.admin,source);assert.equal(a.status,'draft');
  await assert.rejects(run(unpaid,'publish',{expectedVersion:a.version}),e=>e.status===409&&/điều kiện/.test(e.message));
  assert.equal((await album(unpaid)).status,'draft');

  // Paid order: publish opens selection once; close does not exist for concept albums.
  const id=await makeOrder(true);
  a=await run(id,'sync',{expectedVersion:0},users.admin,source);
  a=await run(id,'publish',{expectedVersion:a.version});assert.equal(a.status,'selecting');
  await assert.rejects(run(id,'publish',{expectedVersion:a.version}),e=>e.status===409&&/điều kiện/.test(e.message));
  await assert.rejects(run(id,'close',{expectedVersion:a.version}),e=>e.status===404);

  // reopen gates: status, role, existing delivery, photos.
  await assert.rejects(run(id,'reopen',{expectedVersion:a.version}),e=>e.status===409&&/điều kiện/.test(e.message));
  await setAlbum(id,{status:'queued'});
  await assert.rejects(run(id,'reopen',{expectedVersion:a.version},users.photo),e=>e.status===409&&/điều kiện/.test(e.message));
  await setAlbum(id,{delivery_version:1});
  await assert.rejects(run(id,'reopen',{expectedVersion:a.version}),e=>e.status===409&&/điều kiện/.test(e.message));
  await setAlbum(id,{delivery_version:0});
  const albumId=(await album(id)).id;
  await db.transaction(u=>u.execute('UPDATE album_photos SET available=0 WHERE album_id=?',[albumId]));
  await assert.rejects(run(id,'reopen',{expectedVersion:a.version}),e=>e.status===400&&/ảnh/.test(e.message));
  await db.transaction(u=>u.execute('UPDATE album_photos SET available=1 WHERE album_id=?',[albumId]));
  assert.equal((await album(id)).status,'queued');

  // Successful reopen from queued: back to selecting, finalization cleared, only pending extra requests voided.
  const now=new Date();
  await db.transaction(async u=>{
    await u.insert('payment_requests',{order_id:id,kind:'extra',reference:'extra-pending-'+id,amount:50,status:'pending',created_at:now});
    await u.insert('payment_requests',{order_id:id,kind:'extra',reference:'extra-paid-'+id,amount:60,status:'paid',created_at:now});
    await u.insert('payment_requests',{order_id:id,kind:'revision',reference:'revision-pending-'+id,amount:70,status:'pending',created_at:now});
  });
  await setAlbum(id,{finalized_at:now});
  const version=(await album(id)).version;
  a=await run(id,'reopen',{expectedVersion:version});
  assert.equal(a.status,'selecting');assert.equal(a.version,version+1);
  assert.equal((await album(id)).finalized_at,null);
  assert.equal((await extra(id,'extra-pending-'+id)).status,'void');
  assert.equal((await extra(id,'extra-paid-'+id)).status,'paid');
  assert.equal((await extra(id,'revision-pending-'+id)).status,'pending');

  // awaiting_extra is also reopenable.
  await setAlbum(id,{status:'awaiting_extra'});
  a=await run(id,'reopen',{expectedVersion:a.version});assert.equal(a.status,'selecting');assert.equal(a.version,version+2);
});
test('photo operation enforces lock, limit, availability, input and ownership rules for yearbook and concept',async()=>{
  // Fresh orders keep this test independent from album state left by earlier tests.
  await db.transaction(u=>u.update('users','id',users.admin.sqlId,{role_id:1}));
  const packageId=(await db.readSql(u=>u.one('SELECT package_id FROM yearbook_orders WHERE order_id=?',[orders.yearbook]))).package_id;
  const conceptId=(await db.readSql(u=>u.one('SELECT concept_id FROM concept_orders WHERE order_id=?',[orders.concept]))).concept_id;
  const makeOrder=service=>db.transaction(async u=>{
    const now=new Date(),later=new Date(+now+3600000);
    const id=await u.insert('orders',{service_type:service,client_id:users.owner.sqlId,created_at:now,updated_at:now});
    if(service==='yearbook') await u.insert('yearbook_orders',{order_id:id,package_id:packageId,package_snapshot:'{}',intake_students_snapshot:'[]',members_count:2,requested_start_at:now,requested_end_at:later,location:'Test',intake_status:'approved',lifecycle:'editing',delivery_version:0});
    else {
      await u.insert('concept_orders',{order_id:id,concept_id:conceptId,snapshot:JSON.stringify({name:'Test concept',retouchQuota:2,extraPhotoPrice:10}),people:1,start_at:now,end_at:later,original_start_at:now,status:'shot',reservation_expires_at:now,wardrobe_status:'pending'});
      await u.insert('payment_requests',{order_id:id,kind:'balance',reference:'balance-'+id,amount:1000,status:'paid',created_at:now});
    }
    await u.insert('order_crew',{order_id:id,user_id:users.photo.sqlId,role:'photographer',phase:'assigned'});
    return id;
  });
  const run=(service,id,operation,body,user=users.admin,src)=>executeAlbumCommand(service,id,user,operation,body,'photo-gate-'+crypto.randomBytes(8).toString('hex'),src);
  const album=id=>db.readSql(u=>u.one('SELECT * FROM albums WHERE order_id=?',[id]));
  const photoRow=(albumId,driveId)=>db.readSql(u=>u.one('SELECT * FROM album_photos WHERE album_id=? AND drive_id=?',[albumId,driveId]));
  const setPhoto=(photoId,values)=>db.transaction(u=>u.execute('UPDATE album_photos SET '+Object.keys(values).map(k=>k+'=?').join(',')+' WHERE id=?',[...Object.values(values),photoId]));
  const locked=e=>e.status===409&&/khóa/.test(e.message);
  const [driveA,driveB]=[source.images[0].id,source.images[1].id];

  // ---- yearbook: limit 1 ----
  const y=await makeOrder('yearbook');
  let a=await run('yearbook',y,'configure',{title:'Photo gates',limit:1,folders:['test'],expectedVersion:0},users.admin,source);
  const yAlbum=(await album(y)).id,yA=a.photos.find(p=>p.driveId===driveA).id,yB=a.photos.find(p=>p.driveId===driveB).id;
  const yv=async()=>(await album(y)).version;
  const ypick=async(photoId,body,user=users.owner)=>run('yearbook',y,'photo',{expectedVersion:await yv(),photoId,...body},user);
  await assert.rejects(ypick(yA,{selected:true}),locked);                       // draft album: selection not open yet
  await run('yearbook',y,'publish',{expectedVersion:await yv()});
  await ypick(yA,{selected:true,note:'first'});
  assert.equal((await photoRow(yAlbum,driveA)).selected,1);assert.equal((await photoRow(yAlbum,driveA)).note,'first');
  await assert.rejects(ypick(yB,{selected:true}),e=>e.status===409&&/đủ số ảnh/.test(e.message)); // limit 1 reached
  assert.equal((await photoRow(yAlbum,driveB)).selected,0);
  await ypick(yB,{note:'note only'});                                           // note without selection change is allowed
  assert.equal((await photoRow(yAlbum,driveB)).note,'note only');assert.equal((await photoRow(yAlbum,driveB)).selected,0);
  await ypick(yA,{selected:false});await ypick(yB,{selected:true});               // freeing the slot allows another photo
  assert.equal((await photoRow(yAlbum,driveB)).selected,1);
  await assert.rejects(ypick(yA,{selected:'yes'}),e=>e.status===400);           // selected must be boolean
  await assert.rejects(ypick('999999999',{selected:true}),e=>e.status===404);   // unknown photo
  await assert.rejects(ypick(yA,{selected:true},users.other),e=>e.status===404); // not the order owner
  await setPhoto((await photoRow(yAlbum,driveA)).id,{available:0});
  await assert.rejects(ypick(yA,{selected:true}),e=>e.status===409&&/khả dụng/.test(e.message)); // source vanished
  await ypick(yA,{selected:false});                                             // but it can still be unselected
  await setPhoto((await photoRow(yAlbum,driveA)).id,{available:1});
  await setPhoto((await photoRow(yAlbum,driveA)).id,{version:1});
  await assert.rejects(ypick(yA,{note:'late'}),e=>e.status===409&&/toàn album/.test(e.message)); // delivery photos take album-wide feedback only
  await setPhoto((await photoRow(yAlbum,driveA)).id,{version:-1});
  await assert.rejects(ypick(yA,{selected:true}),e=>e.status===404);           // hidden retouch draft
  await setPhoto((await photoRow(yAlbum,driveA)).id,{version:0});
  await db.transaction(u=>u.update('yearbook_orders','order_id',y,{lifecycle:'delivered'}));
  await assert.rejects(ypick(yA,{selected:true}),locked);                       // order no longer in editing
  await db.transaction(u=>u.update('yearbook_orders','order_id',y,{lifecycle:'editing'}));
  await assert.rejects(ypick(yA,{selected:true,note:'again'}),e=>e.status===409&&/đủ số ảnh/.test(e.message)); // yB still holds the only slot
  assert.equal((await photoRow(yAlbum,driveB)).selected,1);

  // ---- concept: no selection limit; only the selecting phase is writable ----
  const c=await makeOrder('concept');
  a=await run('concept',c,'sync',{expectedVersion:0},users.admin,source);
  const cAlbum=(await album(c)).id,cA=a.photos.find(p=>p.driveId===driveA).id,cB=a.photos.find(p=>p.driveId===driveB).id;
  const cv=async()=>(await album(c)).version;
  const cpick=async(photoId,body,user=users.owner)=>run('concept',c,'photo',{expectedVersion:await cv(),photoId,...body},user);
  await assert.rejects(cpick(cA,{selected:true}),locked); // draft album: selection not open yet
  await run('concept',c,'publish',{expectedVersion:await cv()});
  await cpick(cA,{selected:true});await cpick(cB,{selected:true,note:'both ok'});
  assert.equal((await photoRow(cAlbum,driveA)).selected,1);assert.equal((await photoRow(cAlbum,driveB)).selected,1);
  await assert.rejects(cpick(cA,{selected:null}),e=>e.status===400);
  await setPhoto((await photoRow(cAlbum,driveB)).id,{version:2});
  await assert.rejects(cpick(cB,{note:'x'}),e=>e.status===409&&/bản bàn giao mới nhất/.test(e.message));
  await setPhoto((await photoRow(cAlbum,driveB)).id,{version:0});
  await db.transaction(u=>u.execute("UPDATE albums SET status='queued' WHERE id=?",[cAlbum]));
  await assert.rejects(cpick(cA,{selected:false}),locked);                      // selection already finalized
  assert.equal((await photoRow(cAlbum,driveA)).selected,1);
});
