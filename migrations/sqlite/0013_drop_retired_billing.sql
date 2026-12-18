-- Drop retired Stripe and server-side Apple billing tables (F7).
DROP TABLE IF EXISTS billing_purchase_attempts;
DROP TABLE IF EXISTS billing_customers;
DROP TABLE IF EXISTS stripe_webhook_events;
DROP TABLE IF EXISTS apple_notification_events;
DROP TABLE IF EXISTS apple_deleted_transactions;
DROP TABLE IF EXISTS apple_subscriptions;
DROP TABLE IF EXISTS apple_billing_accounts;
