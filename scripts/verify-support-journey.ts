import assert from 'node:assert/strict';
import { POST as runEndpoint } from '../app/api/support/execute/route';
import { POST as dispatch } from '../app/api/support/dispatch/route';
import { createSupportClient, SAMPLE_IDENTITY, type Activity } from '../lib/support-client';
import { addsTicketDetail, readSupportCases, hasScheduledFollowUp, SUPPORT_STORAGE_KEY, calendarUrl, type SupportCase } from '../lib/support-cases';
import { runDocumentationTool } from '../lib/native-documentation';
import { readResult, sealResult, waitForReceipt } from '../lib/support-receipt';
import { signSupport } from '../lib/support-dispatch';
import { executeSupportTool, findSampleCustomer, readLocalCall, seedCustomers, seedHistory, type Identity, type ToolCall, type ToolName } from '../lib/support-tools';

async function run() {
  process.env.NEXT_AGORA_APP_CERTIFICATE = 'a'.repeat(32);
  process.env.NEXT_PUBLIC_AGORA_APP_ID = 'b'.repeat(32);
  const issue = 'Support request for RTC Server SDK compatibility with different CPU architecture.';
  assert.equal(addsTicketDetail(issue, 'Requesting support for RTC Server SDK compatibility with a different CPU architecture.'), false);
  assert.equal(addsTicketDetail(issue, 'Only reproduced on ARM64 with version 4.5.2.'), true);
  assert.equal(addsTicketDetail('Works on ARM64', 'Does not work on ARM64'), true);
  assert.equal(addsTicketDetail('SDK error -17', 'SDK error 17'), true);
  assert.equal(findSampleCustomer({name:'Jordan Lee',email:'alex@example.com'}), undefined);
  assert.equal(findSampleCustomer({name:' alex morgan ',email:' ALEX@example.COM '})?.id, seedCustomers[0].id);
  const session = { uid: '1001', channel: 'support-test', exp: Date.now() + 60000 };
  const proof = signSupport({ ...session, local: true });
  const values = new Map<string, string>();
  let writes = 0;
  let denyWrites = false;
  const storage: Storage = {
    get length() { return values.size; },
    key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null,
    clear: () => values.clear(), removeItem: k => { values.delete(k); },
    setItem(k,v) { if (denyWrites) throw Error('Storage unavailable'); values.set(k,v); writes++; },
  };
  let identity: Identity = SAMPLE_IDENTITY;
  let active = true;
  let seq = 0;
  const events: Activity[] = [];
  const acks: Activity[] = [];
  const jsonRequest = (body: unknown) => new Request('http://localhost/api/support/execute', { method: 'POST', body: JSON.stringify(body) });
  const client = (request?: typeof fetch) => createSupportClient({
    storage, ...session, identity: () => identity, active: () => active,
    request: request ?? (async (_, init) => runEndpoint(jsonRequest(JSON.parse(String(init?.body))))),
    display: e => events.push(e), acknowledge: async entry => {
      if (entry.result.status === 'saved') assert.deepEqual(readSupportCases(storage).find(t => t.id === entry.result.ticket?.id), entry.result.ticket);
      acks.push(entry);
    },
  });
  let receive = client();
  const call = async (name: ToolName, args: ToolCall['arguments'] = {}, op = 'op-' + ++seq) => {
    await receive(op, proof, { name, arguments: args }); return acks.at(-1)!.result;
  };
  assert.deepEqual(readLocalCall({action:'escalate_ticket', arguments:{ticketId:'', note:'already checked', priority:null, summary:'Microphone is silent', reason:'Caller asked', queue:'Technical Support'}}),
    {name:'escalate_ticket',arguments:{ticketId:'',summary:'Microphone is silent',reason:'Caller asked',queue:'Technical Support'}});
  assert.equal(readLocalCall({action:'reply',arguments:{summary:'please open a ticket'}}),undefined);
  const firstDraft = await call('prepare_ticket',{summary:'I cannot join.'});
  assert.equal(firstDraft.status,'review');
  assert.equal(firstDraft.customer?.id, seedCustomers[0].id);
  assert.equal(firstDraft.history?.[0].id, seedCustomers[0].historyId);
  await call('cancel_draft');
  const profile = await call('lookup_customer');
  assert.equal(profile.customer?.id,seedCustomers[0].id);
  assert.equal(profile.history?.[0].id,seedCustomers[0].historyId);
  assert.equal(writes,0);
  let draft = (await call('prepare_ticket',{summary:'Request more projects',note:'Account reached twenty projects',priority:'normal'})).draft!;
  const sameTurn = { tickets: [], identity, customerId: draft.customerId, draft, callerTurn: 'turn-1', reviewedTurn: 'turn-1' };
  for (const [name,args] of [
    ['prepare_ticket',{summary:'Wrong same-turn edit'}], ['create_ticket',{draftId:draft.id,confirmed:true}],
    ['update_ticket',{ticketId:draft.id, draftId:draft.id, confirmed:true}],
  ] as const) {
    const repeated = executeSupportTool({name,arguments:args}, sameTurn, 'distinct-id');
    assert.equal(repeated.status,'awaiting_confirmation'); assert.deepEqual(repeated.draft,draft); assert.equal(repeated.ticket,undefined);
  }
  const nextTurn = {...sameTurn,callerTurn:'turn-2'};
  assert.equal(executeSupportTool({name:'create_ticket',arguments:{draftId:draft.id,confirmed:true}},nextTurn,'confirmed').status,'ready_to_save');
  const doc = { title:'Setup', href:'https://docs.agora.io/en/introduction/setup', section:'Credentials', excerpt:'Open the project and select Manage credentials.' };
  const state = { documents:[doc], excluded:[], cited:[], overview:false, searches:1 };
  const cite = { name:'cite_documentation' as const, arguments:{reference:'1',quote:'select Manage credentials',answer:'Select Manage credentials.'} };
  const verified = await runDocumentationTool(cite,state);
  assert.equal(verified.status,'cited'); assert.deepEqual(verified.sources,[doc]);
  assert.equal((await runDocumentationTool({...cite,arguments:{...cite.arguments,quote:'An unsupported statement'}},state)).status,'error');
  assert.equal((await runDocumentationTool(cite)).status,'error');
  const sentences = { ...state, documents:[{...doc,excerpt:'Open the project. Check the platform first. Select Manage credentials.'}] };
  const combinedQuote = (quote:string) => runDocumentationTool({...cite,arguments:{...cite.arguments,quote}},sentences);
  assert.equal((await combinedQuote('Open the project. Select Manage credentials.')).status,'cited');
  assert.equal((await combinedQuote('Open the project. Delete the credentials.')).status,'error');
  assert.equal((await call('get_ticket',{ticketId:seedCustomers[0].historyId})).status,'found');
  assert.deepEqual((await call('review_ticket')).draft,draft);
  assert.equal((await call('create_ticket',{draftId:draft.id,confirmed:false})).status,'error');
  assert.equal((await call('create_ticket',{draftId:'CS-000000',confirmed:true})).status,'error');
  assert.equal(writes,0);
  {
    await call('cancel_draft');
    assert.equal((await call('review_ticket')).status,'error');
    assert.equal((await call('create_ticket',{draftId:draft.id,confirmed:true})).status,'error');
  }
  draft = (await call('prepare_ticket',{summary:'Request a project limit increase',note:'20 projects',priority:'high'})).draft!;
  const save = {draftId:draft.id, confirmed:true};
  denyWrites=true;
  assert.equal((await call('create_ticket',save)).status,'error');
  assert.equal(writes,0);
  denyWrites=false;
  const opened = (await call('create_ticket',save,'confirm-same')).ticket!;
  assert.equal(hasScheduledFollowUp(opened),false);
  assert.equal(opened.status,'open'); assert.equal(opened.priority,'high');
  assert.equal(opened.notices?.[0].kind,'confirmation'); assert.equal(writes,1);
  await call('create_ticket',save,'confirm-same');
  assert.equal(writes,1);
  await call('update_ticket',{ticketId:opened.id,note:'Verified in Agora Console',priority:'low',status:'resolved'});
  assert.equal((await call('get_ticket',{ticketId:opened.id})).ticket?.status,'resolved');
  assert.equal((await call('update_ticket',{ticketId:opened.id,status:'invalid'})).status,'error');
  const escalated = (await call('escalate_ticket',{ticketId:opened.id,reason:'Customer requested a person',queue:'Technical Support',summary:'Tried microphone permissions; audio remains silent.'})).ticket!;
  assert.equal(escalated.id,opened.id); assert.equal(escalated.status,'open');
  assert.equal(escalated.handoff?.queue,'Technical Support'); assert.equal(escalated.notices?.length,2);
  assert.equal(escalated.notes?.[0],'Verified in Agora Console');
  assert.equal((await call('escalate_ticket',{ticketId:opened.id,queue:'unknown',summary:'Issue',reason:'Request'})).status,'error');
  const direct = (await call('escalate_ticket',{ticketId:'',reason:'Asked for billing specialist',queue:'Account Support',summary:'Needs help with invoice.'})).ticket!;
  assert.notEqual(direct.id,opened.id);
  assert.equal(hasScheduledFollowUp(direct),false);
  assert.equal(hasScheduledFollowUp({...direct,followUpScheduled:undefined}),false);
  const originalWindow=opened.startsAt;
  draft=(await call('prepare_reschedule',{ticketId:opened.id,followUp:'next'})).draft!;
  assert.notEqual(draft.startsAt,originalWindow);
  const moved=(await call('update_ticket',{ticketId:opened.id,draftId:draft.id,confirmed:true})).ticket!;
  assert.equal(hasScheduledFollowUp(moved),true);
  assert.equal(moved.startsAt,draft.startsAt); assert.ok(calendarUrl(moved).includes('calendar.google.com')); assert.deepEqual(moved.handoff,escalated.handoff);
  receive = client();
  assert.ok((await call('lookup_customer')).history?.some(t=>t.id===opened.id));
  identity=seedCustomers[1];
  const second=await call('lookup_customer');
  assert.deepEqual(second.history?.map(t=>t.id),[seedCustomers[1].historyId]);
  assert.equal((await call('get_ticket',{ticketId:opened.id})).status,'error');
  identity={name:'Unknown',email:'unknown@example.com'};
  assert.equal((await call('lookup_customer')).status,'identity_needed');
  identity=SAMPLE_IDENTITY;
  const old: SupportCase={...seedHistory(seedCustomers[0]),id:'CS-888888',customerId:undefined,status:undefined,priority:undefined,followUpScheduled:undefined};
  assert.equal(hasScheduledFollowUp(old),true);
  values.set(SUPPORT_STORAGE_KEY,JSON.stringify([...readSupportCases(storage),old]));
  assert.equal((await call('get_ticket',{ticketId:old.id})).ticket?.id,old.id);
  await call('lookup_customer');
  draft=(await call('prepare_reschedule',{ticketId:old.id,followUp:''})).draft!;
  assert.equal((await call('update_ticket',{ticketId:old.id,draftId:draft.id,confirmed:true})).ticket?.id,old.id);
  const expired=signSupport({...session,local:true,exp:0});
  const req={request:expired,...session,call:{name:'lookup_customer',arguments:{}},context:{identity,tickets:[]}};
  assert.equal((await runEndpoint(jsonRequest(req))).status,403);
  assert.equal((await runEndpoint(jsonRequest({...req,request:proof,uid:'different'}))).status,403);
  assert.equal((await runEndpoint(jsonRequest({...req,request:proof,operation:'x',call:{name:'unregistered',arguments:{}}}))).status,400);
  const delivered: { request: string; operation:string }[]=[];
  const oldFetch=globalThis.fetch;
  try {
    globalThis.fetch=async (_,init)=>{
      delivered.push(JSON.parse(JSON.parse(String(init?.body)).payload)); return Response.json({result:'success',code:'message_delivered'});
    };
    const native=signSupport(session);
    const invoke=()=>dispatch(new Request('http://localhost/api/support/dispatch',{method:'POST',headers:{authorization:'Bearer '+native},
      body:JSON.stringify({name:'lookup_customer',arguments:{},operation:'sdk-lookup'})}));
    const sealed = sealResult('test-operation', { status: 'ready_to_save', message: 'Validated.', ticket: opened });
    assert.equal(readResult('test-operation', sealed).ticket?.id, opened.id);
    assert.throws(() => readResult('other-operation', sealed));
    const confirmedCreate: ToolCall = { name: 'create_ticket', arguments: save };
    assert.equal((await waitForReceipt('test-operation', Date.now()+1000, confirmedCreate, async()=>({sealed,failed:false}))).status,'saved');
    assert.equal((await waitForReceipt('test-operation', Date.now()+1000, confirmedCreate, async()=>({sealed,failed:true}))).status,'error');
    assert.equal((await waitForReceipt('test-operation', Date.now()+35, confirmedCreate, async()=>undefined)).status,'save_unconfirmed');
    globalThis.fetch=async()=>Response.json({result:'failed'},{status:503});
    assert.equal((await (await invoke()).json()).status,'delivery_unconfirmed');
  } finally { globalThis.fetch=oldFetch; }
  active=false;
  const n=acks.length;
  await call('lookup_customer');
  assert.equal(acks.length,n);
  console.log('Support journey passed: all 9 tools, confirmation/cancellation, history isolation, saved notes, priority, status, handoff, outbox, legacy reschedule, storage failure, replay, signed delivery, expiry and session teardown.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
