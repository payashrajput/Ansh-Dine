#!/bin/bash
cd "$(dirname "$0")"
npm install
[ -f .env ] || cp .env.example .env
npm run dev
