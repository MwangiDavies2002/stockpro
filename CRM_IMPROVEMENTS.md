### CRM Improvement Plan

Following an audit of the current CRM implementation, here is a list of improvements to bring it up to professional standards.

#### 1. Code Quality & Architecture
- **Refactor `crmController.js`**: Split the large file into smaller, focused modules or at least group related logic into helper functions. Use a more robust validation library (like Joi or Zod) instead of manual checks.
- **Unified Naming Convention**: Standardize on `camelCase` for API responses and `snake_case` for database columns consistently. Currently, the frontend and backend are mixing them, leading to confusing mapping code.
- **Service Layer Expansion**: Move more business logic (e.g., lead conversion, registration) into service files to keep controllers slim.
- **Input Sanitization**: Ensure all text inputs are properly sanitized to prevent XSS, especially for fields like `needs` and `discussion`.

#### 2. Functional Improvements
- **Lead History / Audit Trail**: Implement a dedicated `crm_audit_log` to track who changed what in a lead (e.g., "Salesperson X changed stage from 'Qualified' to 'Negotiation'").
- **Enhanced Activity Tracking**: 
    - Support for attachments (or at least links to files).
    - Multi-attendee meetings.
    - More detailed activity outcomes.
- **Lead Scoring System**: Currently, `qualification_score` is a manual field. Implement an automated scoring based on certain criteria (e.g., email provided, budget specified, industry match).
- **Bulk Actions**: Expand beyond reassignment to include bulk stage changes, bulk follow-up scheduling, and bulk deletion/archiving.
- **Improved Reporting**:
    - Conversion time analysis (how long it takes from lead to won).
    - Salesperson performance metrics (conversion rates per person).
    - Visual charts in the frontend (rather than just counts).

#### 3. Frontend / UX
- **Refactor `CRMPage.tsx`**: The file is extremely dense with long lines. Componentize the different tabs and modals into separate files.
- **Rich Text Support**: Use a simple Markdown or Rich Text editor for `needs` and `discussion` fields instead of plain textareas.
- **Notifications**: Implement in-app notifications for overdue follow-ups.
- **Advanced Filtering**: Add date range filters for lead creation and won dates.

#### 4. Database & Schema
- **Indexes**: Ensure proper indexing on `business_id`, `salesperson`, `stage`, and `next_follow_up` for performance.
- **Foreign Keys**: Ensure proper foreign key constraints are defined in `schema.js` (for SQLite) and migrations (for MySQL).

---
*Next steps: I will begin by refactoring the backend controller and services, then move to functional enhancements and frontend improvements.*
