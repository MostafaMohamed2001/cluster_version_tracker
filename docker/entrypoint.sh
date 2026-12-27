#!/bin/sh
set -eu

echo "Applying database migrations..."
npx prisma migrate deploy

echo "Ensuring the initial administrator exists..."
npm run prisma:seed

echo "Starting EGX Version Tracker..."
exec npm run start:prod
