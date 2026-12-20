set search_path = organiser, pg_catalog;

insert into projects (id,name,description,category,colour,status,start_date,target_date) values
('10000000-0000-4000-8000-000000000001','Studio Website','Refresh the studio website and prepare the launch handover.','Work','#6955e8','active',current_date-14,current_date+8),
('10000000-0000-4000-8000-000000000002','Client Onboarding','Make the welcome process clear and repeatable for the next client.','Work','#26a589','active',current_date-9,current_date+12),
('10000000-0000-4000-8000-000000000003','Personal Admin','Keep personal responsibilities and paperwork in one place.','Personal','#eaa34a','active',current_date-6,current_date+10)
on conflict do nothing;

insert into notes (id,title,kind,original,content,summary,project_id,tags,state,pinned,created_at) values
('20000000-0000-4000-8000-000000000001','Website launch check-in','note',
 'Naledi will verify the launch checklist. The team agreed to launch after accessibility sign-off. Please confirm the final copy with Rowan.',
 'Naledi will verify the launch checklist. The team agreed to launch after accessibility sign-off. Please confirm the final copy with Rowan.',
 'Launch is gated on accessibility sign-off. Naledi owns the launch checklist. The final copy still needs confirmation.',
 '10000000-0000-4000-8000-000000000001',array['launch','meeting'],'processed',true,now()-interval '3 hours'),
('20000000-0000-4000-8000-000000000002','New client handover notes','note',
 'Ari to collect the brand files. Ari will verify the sharing permissions on the client brand files. Use one shared onboarding checklist. Find out who can review the welcome email.',
 'Ari to collect the brand files. Ari will verify the sharing permissions on the client brand files. Use one shared onboarding checklist. Find out who can review the welcome email.',
 '', '10000000-0000-4000-8000-000000000002',array['handover'],'review',false,now()-interval '1 day'),
('20000000-0000-4000-8000-000000000003','End-of-week ideas','brainstorm',
 'Idea: keep one place for receipts. Reminder: renew the library membership. Question: can the next planning meeting be shorter?',
 'Idea: keep one place for receipts. Reminder: renew the library membership. Question: can the next planning meeting be shorter?',
 '',null,array['ideas'],'captured',false,now()-interval '2 days')
on conflict do nothing;

insert into tasks (id,title,description,project_id,owner,priority,impact,urgency,status,due_date,estimate,actual,tags,created_at,completed_at) values
('30000000-0000-4000-8000-000000000001','Review homepage feedback','Consolidate the comments before the next homepage revision.','10000000-0000-4000-8000-000000000001','Alex','high',90,70,'in_progress',current_date,45,0,array['design'],now()-interval '4 days',null),
('30000000-0000-4000-8000-000000000002','Send onboarding checklist','Check the welcome information and send the checklist to the project lead.','10000000-0000-4000-8000-000000000002','Alex','high',75,50,'todo',current_date,25,0,array['handover'],now()-interval '2 days',null),
('30000000-0000-4000-8000-000000000003','Confirm launch date','Follow up with Rowan before scheduling the release.','10000000-0000-4000-8000-000000000001','Rowan','urgent',95,80,'waiting',current_date-1,15,0,array['launch'],now()-interval '6 days',null),
('30000000-0000-4000-8000-000000000004','Update the budget tracker','Enter this week’s expenses and check the balances.','10000000-0000-4000-8000-000000000003','Alex','medium',60,15,'todo',current_date+2,30,0,array['finance'],now()-interval '2 days',null),
('30000000-0000-4000-8000-000000000005','Verify the launch checklist','Check the final checklist with Naledi once feedback is resolved.','10000000-0000-4000-8000-000000000001','Naledi','medium',70,20,'blocked',current_date+3,40,0,array['launch'],now()-interval '4 days',null),
('30000000-0000-4000-8000-000000000006','Collect client brand files','Gather the approved brand assets for onboarding.','10000000-0000-4000-8000-000000000002','Ari','medium',50,10,'todo',current_date+5,50,0,array['assets'],now()-interval '1 day',null),
('30000000-0000-4000-8000-000000000007','Prepare initial homepage mockups','','10000000-0000-4000-8000-000000000001','Alex','medium',60,10,'completed',current_date-2,60,55,array['design'],now()-interval '3 days',now()-interval '1 day'),
('30000000-0000-4000-8000-000000000008','Draft the welcome email','','10000000-0000-4000-8000-000000000002','Alex','low',40,0,'completed',current_date-1,30,25,array['handover'],now()-interval '2 days',now()-interval '5 hours'),
('30000000-0000-4000-8000-000000000009','File November receipts','','10000000-0000-4000-8000-000000000003','Alex','low',40,0,'completed',current_date-1,45,35,array['finance'],now()-interval '3 days',now()-interval '1 day')
on conflict do nothing;

insert into task_dependencies values ('30000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000001') on conflict do nothing;
insert into note_task_links values ('30000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000001','Naledi will verify the launch checklist.') on conflict do nothing;
insert into calendar_events (id,title,start_at,end_at,kind,task_id) values
('40000000-0000-4000-8000-000000000001','Homepage review',(current_date+time '09:00') at time zone 'Africa/Johannesburg',(current_date+time '09:45') at time zone 'Africa/Johannesburg','focus','30000000-0000-4000-8000-000000000001'),
('40000000-0000-4000-8000-000000000002','Client handover',(current_date+time '11:00') at time zone 'Africa/Johannesburg',(current_date+time '11:30') at time zone 'Africa/Johannesburg','personal',null),
('40000000-0000-4000-8000-000000000003','Lunch break',(current_date+time '12:30') at time zone 'Africa/Johannesburg',(current_date+time '13:15') at time zone 'Africa/Johannesburg','break',null)
on conflict do nothing;
insert into decisions (id,title,description,decision_on,project_id,people,note_id,excerpt) values
('50000000-0000-4000-8000-000000000001','Require accessibility sign-off before launch','The release will be queued after accessibility checks are signed off.',current_date-1,'10000000-0000-4000-8000-000000000001',array['Naledi'],'20000000-0000-4000-8000-000000000001','The team agreed to launch after accessibility sign-off.')
on conflict do nothing;
insert into focus_sessions (id,task_id,started_at,ended_at,seconds,mode) values
('60000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000007',(current_date+time '08:00') at time zone 'Africa/Johannesburg',(current_date+time '08:45') at time zone 'Africa/Johannesburg',2700,'pomodoro')
on conflict do nothing;

insert into ai_processing_runs (id,note_id,model,summary,result,state) values
('70000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','fictional-seed',
 'Ari owns the brand file permissions check. The welcome email still needs a reviewer and neither follow-up has a confirmed deadline.',
 '{"tags":["handover"],"items":[]}'::jsonb,'pending') on conflict do nothing;
insert into ai_suggestions (id,run_id,kind,proposal) values
('80000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001','task',
 '{"title":"Verify client brand file permissions","description":"Check who can access the client brand files before handover.","owner":"Ari","owner_source":"explicit","due_date":null,"deadline_source":"missing","deadline_question":"When should Ari finish checking permissions?","project_id":"10000000-0000-4000-8000-000000000002","new_project":"","priority":"medium","impact":65,"urgency":20,"estimate":20,"tags":["handover"],"excerpt":"Ari will verify the sharing permissions on the client brand files.","dependency_ids":[],"prerequisite_titles":[],"duplicate_id":null,"match":"new","reason":"Access needs to be checked before the files are shared."}'::jsonb),
('80000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000001','task',
 '{"title":"Find a welcome email reviewer","description":"Identify someone who can review the onboarding welcome email.","owner":"Alex","owner_source":"suggested","due_date":null,"deadline_source":"missing","deadline_question":"When do you need the reviewer confirmed?","project_id":"10000000-0000-4000-8000-000000000002","new_project":"","priority":"low","impact":40,"urgency":10,"estimate":15,"tags":["handover"],"excerpt":"Find out who can review the welcome email.","dependency_ids":[],"prerequisite_titles":[],"duplicate_id":null,"match":"new","reason":"A reviewer has not been confirmed."}'::jsonb)
on conflict do nothing;

reset search_path;
