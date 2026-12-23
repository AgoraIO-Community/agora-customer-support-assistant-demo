import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

const origin = process.env.SUPPORT_QA_URL || 'http://localhost:3000';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'support-consultations-'));
const storageKey = 'agora-support-cases-v1';

async function installMicrophone(page) {
  await page.addInitScript(key => {
    window.caseWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name, value) {
      const result = setItem.call(this, name, value);
      if (this === localStorage && name === key) window.caseWrites++;
      return result;
    };
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      if (!constraints.audio) return original(constraints);
      const audio = new AudioContext();
      const mic = audio.createMediaStreamDestination();
      window.playCaller = async encoded => {
        await audio.resume();
        const source = audio.createBufferSource();
        source.buffer = await audio.decodeAudioData(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer);
        source.connect(mic);
        await new Promise(resolve => { source.onended = resolve; source.start(); });
      };
      return mic.stream;
    };
  }, storageKey);
}

function transcript(page) {
  return page.locator('[role=log] [data-slot=message]').evaluateAll(rows => rows.map(row => {
    const bubble = row.querySelector('[data-slot=bubble-content]').cloneNode(true);
    const links = [...bubble.querySelectorAll('a')].map(a => a.href);
    bubble.querySelector('ul.support-document-links')?.remove();
    return { role: row.dataset.align === 'end' ? 'user' : 'assistant', text: bubble.textContent.trim(), links,
      live: !!row.querySelector('[data-slot=message-header] span') };
  }));
}

function checkReply(turn, pattern) {
  assert.match(turn.reply, pattern);
}

function checkSource(turn) {
  assert.ok(turn.links.length, 'Expected a citation on this answer');
  const sources = turn.tools.flatMap(tool => tool.sources || []);
  for (const link of turn.links) {
    assert.ok(sources.some(source => source.href === link), 'Citation must come from this turn: ' + link);
  }
}

const recordingQuestion = 'Where is the quickstart for Agora Cloud Recording?';
const correction = 'That recording guide is the wrong link. I need real time captions in my existing Agora Web RTC app. Which guide should I use?';
const offerRequest = 'My Web SDK remote audio is still silent after checking subscription, playback and speakers. We have exhausted troubleshooting. What can we do next?';

const cases = {
  async console({ ask }) {
    const turn = await ask('In Agora Console, how do I open Manage credentials from my project card and copy the App ID? Please check the official documentation.');
    checkReply(turn, /app id|credential|project card|settings/i);
    checkSource(turn);
  },
  async capability({ ask }) {
    const overview = await ask('What languages does Agora real time speech to text support? Please find the official Supported languages page.');
    checkSource(overview);
    const spanish = await ask('What about Spanish?');
    checkReply(spanish, /Spanish|official|verify/i);
    checkSource(spanish);
    assert.ok(spanish.tools.flatMap(t => t.sources || []).some(s => spanish.links.includes(s.href) && /Spanish|es-ES/i.test(s.excerpt || '')),
      'Expected evidence about Spanish');
  },
  async integration({ ask }) {
    const clarification = await ask('I want to add live captions. What do you need to know about my app?');
    checkReply(clarification, /platform|web|mobile|SDK|framework|application/i);
    assert.ok((clarification.reply.match(/\?/g) || []).length <= 1, 'Expected one focused clarification');
    const steps = await ask('I already have an Agora Web RTC app. How do I add real time captions to it?');
    checkSource(steps);
    checkReply(steps, /transcri|speech.to.text|caption/i);
  },
  async troubleshooting({ ask }) {
    const first = await ask('My web app joins a channel, but I cannot hear the remote user. What should I check first?');
    checkSource(first);
    checkReply(first, /audio|sound|playback/i);
    const next = await ask('I have already subscribed to the remote audio track. It is still silent. What else should I check?');
    checkReply(next, /play|output|speaker|volume|autoplay|publish|mute|permission|device|receiver|sender|call details|audio receiving/i);
    const closed = await ask('That fixed the sound. Thanks, we can stop troubleshooting.');
    assert.doesNotMatch(closed.reply, /try (checking|restarting)|next.{0,10}check/i);
  },
  async correction({ ask }) {
    const old = await ask(recordingQuestion);
    checkSource(old);
    const updated = await ask(correction);
    checkSource(updated);
    assert.ok(updated.links.every(url => !old.links.includes(url)), 'Rejected source appeared on the corrected answer');
    checkReply(updated, /caption|transcri|speech.to.text/i);
  },
  async ticket({ ask }) {
    const info = await ask('How does a developer submit a support ticket to Agora? I am only asking about the process.');
    if (info.links.length) checkSource(info);
    else checkReply(info, /could not|unable|verify|official documentation/i);
    assert.ok(!info.tools.some(t => t.name === 'prepare_ticket'), 'Information request opened a draft');
    const draft = await ask('Please open a demo ticket for me about missing project credentials.');
    assert.ok(draft.tools.some(t => t.name === 'prepare_ticket' && t.status === 'review'));
    const saved = await ask('Yes, I confirm. Save that ticket.', 1);
    assert.ok(saved.tools.some(t => t.name === 'create_ticket'));
    assert.equal(saved.records.length, 1);
    assert.ok(saved.reply.includes(saved.records[0].id), 'Spoken reply should identify the saved ticket');
  },
  async accept({ ask }) {
    const offer = await ask(offerRequest);
    checkReply(offer, /handoff|hand.?off|human|queue|escalat/i);
    const saved = await ask('Yes, go ahead with the simulated handoff.', 1);
    assert.equal(saved.records.length, 1);
    assert.ok(saved.records[0].handoff);
    assert.ok(saved.tools.some(t => t.name === 'escalate_ticket'));
    checkReply(saved, /simulat|demo queue/i);
    assert.doesNotMatch(saved.reply, /will (assist|contact|call|reach out)|transferred to a (real )?human/i);
  },
  async decline({ ask }) {
    const offer = await ask(offerRequest);
    checkReply(offer, /handoff|hand.?off|human|queue|escalat/i);
    const declined = await ask('No thanks, skip the handoff. Just summarize the checks we tried.');
    checkReply(declined, /subscri|playback|speaker/i);
    assert.ok(!declined.tools.some(t => t.name === 'escalate_ticket'));
  },
  async rtc_overview({ ask }) {
    const turn = await ask('Please give me the official overview of Agora real time communication, including video and voice use cases.');
    checkSource(turn);
    checkReply(turn, /RTC|real.time|video|voice/i);
  },
  async rtc_quickstart({ ask }) {
    const turn = await ask('What is the official real time communication quickstart for creating a basic app and joining the first channel?');
    checkSource(turn);
    checkReply(turn, /quickstart|channel|SDK|join/i);
  },
  async web_join({ ask }) {
    const turn = await ask('For the Agora Web SDK, which method should I use to join an RTC channel?');
    checkSource(turn);
    checkReply(turn, /join/i);
  },
  async screen_share({ ask }) {
    const turn = await ask('How do I share my screen in the Agora Web SDK?');
    checkSource(turn);
    checkReply(turn, /screen|createScreenVideoTrack/i);
  },
  async cloud_recording({ ask }) {
    const turn = await ask('How do I start Agora Cloud Recording using the REST API?');
    checkSource(turn);
    checkReply(turn, /record|REST|quickstart/i);
  },
  async token_authentication({ ask }) {
    const turn = await ask('How do I secure Agora real time users with tokens before production?');
    checkSource(turn);
    checkReply(turn, /token|auth|official|verify/i);
  },
  async voice_calling({ ask }) {
    const turn = await ask('Where is the official Agora Voice Calling quickstart?');
    checkSource(turn);
    checkReply(turn, /voice|quickstart|RTC/i);
  },
  async translation_setup({ ask }) {
    const turn = await ask('How do I configure real-time speech translation in Agora?');
    checkSource(turn);
    checkReply(turn, /translation|language/i);
  },
  async conversational_platform({ ask }) {
    const turn = await ask('How do I create an agent and start a session in the Conversational AI Platform?');
    checkSource(turn);
    checkReply(turn, /agent|session|platform|official|verify|ARES/i);
  },
  async ios_quickstart({ ask }) {
    const turn = await ask('What is the official Apple mobile quickstart for Agora video and voice?');
    checkSource(turn);
    checkReply(turn, /iOS|Swift|quickstart/i);
  },
  async browser_support({ ask }) {
    const turn = await ask('Which browsers does the Agora Web SDK support?');
    checkSource(turn);
    checkReply(turn, /browser|Safari|Chrome|Firefox/i);
  },
  async server_gateway({ ask }) {
    const turn = await ask('Please find the official Server Gateway overview page and explain its purpose.');
    checkSource(turn);
    checkReply(turn, /server|gateway|RTC/i);
  },
};

// These two cases exercise the local browser's documentation transport with controlled failures.
async function failedCorrection({ ask, page, transport }, failure) {
  assert.equal(transport, 'local', 'Fault injection requires a loopback session');
  const previous = {
    title: 'Console overview', section: 'Project credentials',
    href: 'https://docs.agora.io/en/introduction/console-setup',
    excerpt: 'Select Manage credentials on the project card to find the App ID.',
  };
  let rejectSource = false;
  let injected = 0;
  await page.route('**/api/support/documentation', route => {
    if (!rejectSource) return route.fulfill({ json: { status: 'matched', documents: [previous] } });
    injected++;
    if (failure === 'timeout') return route.abort('timedout');
    return route.fulfill({ json: { status: 'no_match' } });
  });
  const first = await ask('Where in Agora Console can I find my project App ID? Please look up the official guide.');
  checkSource(first);
  rejectSource = true;
  const corrected = await ask('That Console guide does not answer my question. Please find an example of using the App ID in an existing Web SDK app.');
  assert.ok(injected, 'The correction did not reach the documentation route');
  assert.deepEqual(corrected.links, [], 'The current answer still cites a rejected guide');
  checkReply(corrected, /unable|unavailable|temporarily|try again|could not|couldn.t|can.t|cannot|could you|which|clarif|verif/i);
}
cases.empty = context => failedCorrection(context, 'empty');
cases.timeout = context => failedCorrection(context, 'timeout');

async function runCase(browser, name) {
  const context = await browser.newContext({ permissions: ['microphone'] });
  const page = await context.newPage();
  const report = { name, origin, turns: [], tools: [] };
  const recordResponse = async response => {
    const url = new URL(response.url());
    if (url.origin !== new URL(origin).origin) return;
    if (!['/api/support/documentation', '/api/support/execute', '/api/invite-agent'].includes(url.pathname)) return;
    const data = await response.json();
    if (url.pathname.endsWith('invite-agent')) {
      report.transport = data.supportProof ? 'local' : 'hosted';
    } else {
      report.tools.push({ name: data.call?.name || 'search_documentation', status: data.result?.status || data.status,
        query: data.call?.arguments?.query || response.request().postDataJSON()?.query,
        sources: data.result?.sources || data.result?.documentation?.documents || data.documents });
    }
  };
  page.on('response', response => recordResponse(response).catch(error => { report.captureError = error.message; }));
  let expectedWrites = 0;
  async function ask(prompt, writes = 0) {
    expectedWrites = writes;
    const turn = { prompt, tools: [] };
    report.turns.push(turn);
    console.log(name, prompt);
    const file = path.join(output, name + '.wav');
    execFileSync('say', ['-v', 'Samantha', '-o', file, '--data-format=LEI16@24000', prompt], { timeout: 20000 });
    assert.ok(fs.statSync(file).size > 1000, 'Speech synthesis produced an empty clip');
    const offset = (await transcript(page)).length;
    const toolOffset = report.tools.length;
    await page.evaluate(clip => window.playCaller(clip), fs.readFileSync(file).toString('base64'));
    const deadline = Date.now() + 60000;
    let lastContent = '';
    let lastChange = Date.now();
    try {
      while (Date.now() < deadline) {
        const rows = (await transcript(page)).slice(offset);
        const caller = rows.findIndex(row => row.role === 'user');
        const reply = rows.slice(caller + 1).filter(row => row.role === 'assistant');
        const content = JSON.stringify(reply);
        if (lastContent !== content) {
          lastContent = content;
          lastChange = Date.now();
        }
        if (Date.now() - lastChange >= 3500 && caller >= 0 && reply.length && reply.every(row => !row.live && row.text && row.text !== '…')) {
          turn.reply = reply.map(row => row.text).join(' ');
          turn.links = reply.flatMap(row => row.links);
          break;
        }
        await page.waitForTimeout(400);
      }
      assert.ok(turn.reply, 'Timed out waiting for a finalized caller turn and reply');
    } finally {
      turn.transcript = (await transcript(page)).slice(offset);
      turn.tools = report.tools.slice(toolOffset);
      Object.assign(turn, await page.evaluate(key => ({
        writes: window.caseWrites, records: JSON.parse(localStorage.getItem(key) || '[]'),
      }), storageKey));
    }
    assert.equal(turn.writes, writes, 'Unexpected cumulative ticket writes');
    assert.ok(!report.captureError, report.captureError);
    await page.waitForTimeout(1500);
    return turn;
  }

  try {
    await installMicrophone(page);
    await page.goto(origin, { waitUntil: 'load' });
    await page.waitForFunction(() => {
      const button = [...document.querySelectorAll('button')].find(el => /Start customer support/i.test(el.textContent));
      return button && Object.keys(button).some(key => key.startsWith('__reactProps'));
    });
    await page.getByRole('button', { name: 'Start customer support', exact: true }).click();
    await page.waitForFunction(() => window.playCaller && document.querySelector('[role=log]')?.innerText.includes('What are you working on?'), null, { timeout: 55000 });
    await page.waitForTimeout(3500);
    await cases[name]({ ask, page, transport: report.transport });
  } catch (error) {
    report.error = error.message;
    report.pageAtFailure = await page.locator('main').innerText({ timeout: 3000 }).catch(() => '');
  } finally {
    try {
      const stop = page.getByRole('button', { name: 'End voice session' });
      if (await stop.isVisible()) {
        await stop.click();
        await page.getByRole('heading', { name: 'Session ended.' }).waitFor({ timeout: 20000 });
        report.finalWrites = await page.evaluate(() => window.caseWrites);
        assert.equal(report.finalWrites, expectedWrites, 'Unexpected ticket writes at session end');
      }
    } catch (error) { report.cleanupError = error.message; }
    await context.close();
    fs.writeFileSync(path.join(output, name + '.json'), JSON.stringify(report, null, 2));
  }
  console.log(name, report.error || report.cleanupError || 'PASS');
  return !report.error && !report.cleanupError;
}

async function main() {
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
  const selected = process.argv.length > 2 ? process.argv.slice(2)
    : Object.keys(cases).filter(name => loopback || !['empty', 'timeout'].includes(name));
  for (const name of selected) assert.ok(Object.hasOwn(cases, name), 'Unknown case: ' + name);
  console.log('Evidence', output);
  const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  try {
    for (const name of selected) if (!await runCase(browser, name)) process.exitCode = 1;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
