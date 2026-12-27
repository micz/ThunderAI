// The calendar event action with an answer holding one or several events (spec 02 "Calendar event:
// several events in one answer"): the real menu action, prompt preparation, model-worker protocol
// and Sparks transport. The model, message pane and companion are simulated (no network).
import assert from 'node:assert/strict';
import { bgContext } from './context.mjs';
import { API, assertClean } from './flows.mjs';
import { answering } from './fake-worker.mjs';
import { caseTests } from '../helpers/known-issues/background.mjs';

const k=caseTests('46-calendar-multiple-events');
let outgoing=[], modelAnswer='', failing=[];
const ctx=await bgContext({
    local:{...API,get_calendar_event:true,calendar_append_email_link:true,
        calendar_enforce_timezone:true,calendar_timezone:'Europe/Paris',calendar_reminder_enabled:true},
    external:async (id,message) => {
        assert.equal(id,'thunderai-sparks@micz.it');
        if (message.action==='checkPresence') return '3.1.1';
        if (message.action==='getCapabilities') return {calendarEventFields:['categories'],calendarCategories:['Travel']};
        if (message.action==='openCalendarEventDialog') {
            const data=JSON.parse(message.calendar_event_data);
            outgoing.push(data);
            return failing.includes(data.summary) ? {result:'error',error:'Cannot open '+data.summary} : 'ok';
        }
        throw new Error('Unexpected action '+message.action);
    },
    mail:{accounts:[{id:'acc1',name:'Synthetic account',identities:[{id:'id1',email:'me@example.test'}]}]},
    setup(m) { m.addTab({id:7,type:'messageDisplay',active:true}); },
});
const header=ctx.m.addMessage({headerMessageId:'synthetic-trip@example.test'});
ctx.m.tab(7).displayed=header.id;
ctx.m.tabAnswer=(_id,message) => {
    if (['getSelectedText','getTextOnly'].includes(message.command)) return 'Synthetic outbound and return trip';
    if (message.command==='getOnlyTypedText') return {text:'',html:''};
    if (['getFullHtml','getSelectedHtml','getOnlyQuotedText'].includes(message.command)) return '';
    return true;
};
ctx.workers.respond=answering(() => modelAnswer);

const OUTBOUND={startDate:'2027-03-01T10:00:00',endDate:'2027-03-01T14:00:00',summary:'Outbound',
    description:'Seat {12A}, gate [B]',forceAllDay:false,attendees:[],reminderMinutes:'90',categories:['Travel','unknown']};
const RETURN={startDate:'20270310T180000',endDate:'20270311T070000',summary:'Return',
    description:'',forceAllDay:false,attendees:[],categories:[]};

async function run(answer) {
    modelAnswer=answer;
    outgoing=[];
    const alertsBefore=ctx.m.sentTo(7,'sendAlert').length;
    const result=await ctx.bg.$eval('menus').executeMenuAction('prompt_get_calendar_event');
    return {result,alerts:ctx.m.sentTo(7,'sendAlert').slice(alertsBefore),prompt:ctx.workers.prompts().at(-1)};
}
const summaries=() => outgoing.map(data => data.summary);

k.test('one-dialog-per-event', 'an array opens one dialog per event, in order, each normalized on its own', async () => {
    const {result,alerts}=await run(JSON.stringify([OUTBOUND,RETURN]));
    assert.deepEqual(result,{ok:'1'});
    assert.deepEqual(alerts,[]);
    assert.deepEqual(summaries(),['Outbound','Return']);
    const [first,second]=outgoing;
    assert.deepEqual([first.startDate,first.endDate],['20270301T100000','20270301T140000']);
    assert.deepEqual([second.startDate,second.endDate],['20270310T180000','20270311T070000']);
    assert.deepEqual([first.reminderMinutes,second.reminderMinutes],[90,-1]);
    assert.deepEqual([first.categories,second.categories],[['Travel'],[]]);
    for (const data of outgoing) {
        assert.equal(data.timezone,'Europe/Paris');
        assert.equal(data.description.split('mid:synthetic-trip@example.test').length,2,'the link is added once');
    }
});

k.test('single-object', 'a single object still opens one dialog', async () => {
    const {result}=await run(JSON.stringify(OUTBOUND));
    assert.deepEqual(result,{ok:'1'});
    assert.deepEqual(summaries(),['Outbound']);
});

k.test('text-around', 'a code fence, text around the array and raw line breaks in a string are tolerated', async () => {
    const answer='Here are the events:\n```json\n'+JSON.stringify([OUTBOUND,{...RETURN,description:'one|two'}],null,2).replace('one|two','one\ntwo')+'\n```\nDone.';
    const {result}=await run(answer);
    assert.deepEqual(result,{ok:'1'});
    assert.deepEqual(summaries(),['Outbound','Return']);
    assert.ok(outgoing[1].description.startsWith('one\ntwo'));
});

k.test('one-dialog-fails', 'an event whose dialog fails does not stop the others, and is reported once', async t => {
    t.after(() => { failing=[]; });
    failing=['Outbound'];
    let r=await run(JSON.stringify([OUTBOUND,RETURN]));
    assert.deepEqual(r.result,{ok:'0'});
    assert.deepEqual(summaries(),['Outbound','Return']);
    assert.equal(r.alerts.length,1);
    assert.ok(r.alerts[0].message.includes('Cannot open Outbound'));

    failing=['Outbound','Return'];
    r=await run(JSON.stringify([OUTBOUND,RETURN]));
    assert.deepEqual(r.result,{ok:'0'});
    assert.equal(r.alerts.length,1,'one alert, with the first error');
    assert.ok(r.alerts[0].message.includes('Cannot open Outbound'));
});

k.test('no-event', 'an answer with no object, cut off, or with an item that is no object, opens nothing and is reported', async () => {
    const one=JSON.stringify(OUTBOUND), several=JSON.stringify([OUTBOUND,RETURN]);
    for (const answer of [' ','[]',one.slice(0,20),several.slice(0,-1),several.slice(0,-40),'['+one+',"x"]','[['+one+']]']) {
        const {result,alerts}=await run(answer);
        assert.deepEqual(result,{ok:'0'},answer);
        assert.deepEqual(outgoing,[],answer);
        assert.equal(alerts.length,1,answer);
    }
});

k.test('no-leak', 'no live worker, unhandled rejection or unmodelled API', () => assertClean(ctx));
k.coverage();
