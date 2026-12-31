# Database

`libs/workflow/sql/002_durable_orchestration.sql`: four tables (version state, signal, task, fault), five columns on runs, replaced step validation and run guard, one trigger on actions, one permission. Forward only. **Never applied to any database.**
