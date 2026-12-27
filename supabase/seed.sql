set search_path = organiser, pg_catalog;

insert into projects (id, name, category, colour, target_date) values
  ('a1000000-0000-4000-8000-000000000001', 'Photography workshop', 'Work', '#595d65', '2027-02-20'),
  ('a1000000-0000-4000-8000-000000000002', 'Research portfolio', 'Study', '#858990', '2027-03-05')
on conflict do nothing;

insert into notes (id, title, kind, original, content, summary, project_id, tags, pinned, state, created_at)
select id::uuid, title, kind, body, body, summary, project_id::uuid, tags, pinned, state, now() - age
from (values
  ('a2000000-0000-4000-8000-000000000001', 'Workshop planning meeting', 'note',
   'We can use the library studio for the photography workshop on 20 February. Sam booked the room ahead of the 2 February 2027 deadline. Priya will draft the invitation by 5 February 2027. Leo will send it to the class by 9 February 2027.',
   'The library studio is booked for 20 February. Priya will draft the invitation and Leo will send it to the class.',
   'a1000000-0000-4000-8000-000000000001', array['workshop'], true, 'processed', interval '9 days'),
  ('a2000000-0000-4000-8000-000000000002', 'Portfolio voice note', 'audio',
   'Okay, the interviews are done. Maya will pick three quotes for the portfolio by 3 March 2027. We need to check the consent forms first.',
   '', 'a1000000-0000-4000-8000-000000000002', array['interviews'], false, 'review', interval '1 hour'),
  ('a2000000-0000-4000-8000-000000000003', 'Ideas for the photo walk', 'brainstorm',
   'Try a short walk around the library. Look for reflections in windows, shadows on the stairs and repeating patterns in the brickwork.',
   '', 'a1000000-0000-4000-8000-000000000001', array['ideas'], false, 'captured', interval '2 hours')
) as examples(id, title, kind, body, summary, project_id, tags, pinned, state, age)
on conflict do nothing;

insert into tasks (id, title, project_id, category, owner, priority, status, due_date, created_at, completed_at) values
  ('a3000000-0000-4000-8000-000000000001', 'Book the library studio', 'a1000000-0000-4000-8000-000000000001',
   'Work', 'Sam', 'medium', 'completed', '2027-02-02', now() - interval '9 days', now()),
  ('a3000000-0000-4000-8000-000000000002', 'Draft the workshop invitation', 'a1000000-0000-4000-8000-000000000001',
   'Work', 'Priya', 'high', 'in_progress', '2027-02-05', now() - interval '9 days', null),
  ('a3000000-0000-4000-8000-000000000003', 'Send the invitation to the class', 'a1000000-0000-4000-8000-000000000001',
   'Work', 'Leo', 'medium', 'todo', '2027-02-09', now() - interval '2 days', null),
  ('a3000000-0000-4000-8000-000000000004', 'Check interview consent forms', 'a1000000-0000-4000-8000-000000000002',
   'Study', 'Maya', 'high', 'todo', '2027-02-26', now(), null)
on conflict do nothing;

insert into note_task_links (task_id, note_id, excerpt) values
  ('a3000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'Sam booked the room ahead of the 2 February 2027 deadline.'),
  ('a3000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000001', 'Priya will draft the invitation by 5 February 2027.'),
  ('a3000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000001', 'Leo will send it to the class by 9 February 2027.'),
  ('a3000000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-000000000002', 'We need to check the consent forms first.')
on conflict do nothing;

insert into task_dependencies (task_id, prerequisite_id) values
  ('a3000000-0000-4000-8000-000000000003', 'a3000000-0000-4000-8000-000000000002')
on conflict do nothing;

insert into ai_processing_runs (id, note_id, model, summary, result, state) values
  ('a4000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'fictional-seed',
   'The interviews are complete. After checking consent, Maya will select three quotes for the portfolio.',
   '{"tags":["interviews"],"items":[]}', 'pending')
on conflict do nothing;

insert into ai_suggestions (id, run_id, kind, proposal) values
  ('a5000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'task',
   '{
      "title":"Select three interview quotes", "description":"Choose quotes for the research portfolio.",
      "owner":"Maya", "owner_source":"explicit", "due_date":"2027-03-03", "deadline_source":"explicit",
      "deadline_question":"", "project_id":"a1000000-0000-4000-8000-000000000002", "new_project":"",
      "priority":"medium", "impact":60, "urgency":20, "estimate":30, "tags":["interviews"],
      "excerpt":"Maya will pick three quotes for the portfolio by 3 March 2027.",
      "dependency_ids":["a3000000-0000-4000-8000-000000000004"], "prerequisite_titles":[],
      "duplicate_id":null, "match":"new", "reason":"Check consent before selecting quotes."
    }')
on conflict do nothing;

insert into ai_conversations (id, title) values
  ('a6000000-0000-4000-8000-000000000001', 'Who is sending the workshop invitation?')
on conflict do nothing;

insert into ai_messages (id, conversation_id, role, body, references_json, created_at) values
  ('a7000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 'user',
   'Who is sending the workshop invitation?', '[]', now() - interval '1 minute'),
  ('a7000000-0000-4000-8000-000000000002', 'a6000000-0000-4000-8000-000000000001', 'assistant',
   'Leo will send it to the class by 9 February 2027. Priya is drafting it first, with a deadline of 5 February.',
   '[{"view":"tasks","id":"a3000000-0000-4000-8000-000000000003","title":"Send the invitation to the class"},
     {"view":"notes","id":"a2000000-0000-4000-8000-000000000001","title":"Workshop planning meeting","excerpt":"Leo will send it to the class by 9 February 2027."}]', now())
on conflict do nothing;

reset search_path;
