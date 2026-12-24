// {%mail_links%} in the menu action [#1072], spec 03 "Mail links": getSelectedLinks is asked only
// when the prompt holds the token, never for the clipboard text, and its answer reaches the prompt.
// The message pane is simulated: reading the links in a real document is the compose area's.
import assert from 'node:assert/strict';
import { bgContext } from './context.mjs';
import { API, assertClean } from './flows.mjs';
import { answering } from './fake-worker.mjs';
import { caseTests } from '../helpers/known-issues/background.mjs';

const k=caseTests('47-mail-links');
const LINKS='LINKS=[{%mail_links%}]';
let selectedLinks=[];
const ctx=await bgContext({
    local:{...API,get_calendar_event:true,get_calendar_event_from_clipboard:true,calendar_no_selection:true,
        add_tags:true,add_tags_account_settings:{acc1:{prompt_text:'Tags as JSON. '+LINKS}}},
    external:async (_id,message) => ({checkPresence:'3.2.1',openCalendarEventDialog:'ok'})[message.action] ?? null,
    mail:{accounts:[{id:'acc1',name:'Synthetic account',identities:[{id:'id1',email:'me@example.test'}]}],
        folders:[{id:'f-inbox',accountId:'acc1',name:'Inbox',path:'/Inbox',specialUse:['inbox']}]},
    setup(m) { m.addTab({id:7,type:'messageDisplay',active:true}); },
});
ctx.m.tab(7).displayed=ctx.m.addMessage({headerMessageId:'synthetic-links@example.test',folderId:'f-inbox'}).id;
ctx.m.tabAnswer=(_id,message) => {
    if (message.command==='getSelectedLinks') return {links:selectedLinks,base_href:'imap://mail.example.test/INBOX?number=1'};
    if (message.command==='getOnlyTypedText') return {text:'',html:''};
    if (['getSelectedText','getTextOnly'].includes(message.command)) return 'Synthetic seminar';
    if (['getSelectedHtml','getFullHtml','getOnlyQuotedText'].includes(message.command)) return '';
    return true;
};
ctx.workers.respond=answering(() => JSON.stringify({startDate:'2026-11-04T14:00:00',endDate:'2026-11-04T15:00:00',summary:'S'}));

// Runs the calendar event action with that prompt text: the prompt sent, and how many times the
// links of the selection were asked for.
async function run(t,text,id='prompt_get_calendar_event') {
    const stored=(await ctx.prompts.getSpecialPrompts()).map(p => p.id===id ? {...p,text} : p);
    await ctx.ctl.browser.storage.local.set({_special_prompts:stored});
    await ctx.bg._reload_menus();
    t.after(async () => {
        await ctx.ctl.browser.storage.local.remove('_special_prompts');
        await ctx.bg._reload_menus();
    });
    const before=ctx.m.sentTo(7,'getSelectedLinks').length;
    await ctx.bg.$eval('menus').executeMenuAction(id);
    return {prompt:ctx.workers.prompts().at(-1),requests:ctx.m.sentTo(7,'getSelectedLinks').length-before};
}

k.test('asked', 'the links the selection touches reach the prompt, asked for once', async t => {
    selectedLinks=[{text:'Join',href:'https://example.org/join',hidden:false}];
    const {prompt,requests}=await run(t,LINKS+' again {% mail_links : 5 %}');
    assert.equal(requests,1);
    assert.ok(prompt.includes('LINKS=[[{"text":"Join","url":"https://example.org/join"}]] again [{"text":"Join"'),prompt);
});

k.test('not-asked', 'a prompt without the token asks nothing', async t => {
    const {requests}=await run(t,'JSON of {%mail_text_body_or_selected%}');
    assert.equal(requests,0);
});

k.test('clipboard', 'the clipboard text asks nothing and gives []', async t => {
    const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{readText:async () => 'Copied text'}}});
    t.after(() => Object.defineProperty(globalThis,'navigator',previous));
    const {prompt,requests}=await run(t,LINKS+' {%mail_text_body_or_selected%}','prompt_get_calendar_event_from_clipboard');
    assert.equal(requests,0);
    assert.ok(prompt.includes('LINKS=[[]] Copied text'),prompt);
});

k.test('account-prompt', 'Add Tags: the token in the account\'s own prompt text is enough, the global text has none', async () => {
    selectedLinks=[{text:'Join',href:'https://example.org/join',hidden:false}];
    const before=ctx.m.sentTo(7,'getSelectedLinks').length;
    await ctx.bg.$eval('menus').executeMenuAction('prompt_add_tags');
    assert.equal(ctx.m.sentTo(7,'getSelectedLinks').length-before,1);
    assert.ok(ctx.workers.prompts().at(-1).includes('LINKS=[[{"text":"Join","url":"https://example.org/join"}]]'));
});

k.test('clean', 'nothing unmodelled was used', () => assertClean(ctx));
k.coverage();
