#!/bin/bash
# LeadSathi ko ek double-click me chalata hai. Band karne ke liye is window me Ctrl + C.
cd "$(dirname "$0")"
ROOT="$(pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
lsof -ti tcp:4000 -ti tcp:5173 2>/dev/null | xargs kill 2>/dev/null
echo ""
echo "  ===== LEADSATHI ====="
echo ""
if ! command -v node >/dev/null 2>&1; then
  echo "  Node.js nahi mila. nodejs.org se LTS install karein."; open "https://nodejs.org/en/download"; read -p "  Enter..."; exit 1
fi

cd "$ROOT/server"
[ -f .env ] || cp .env.example .env
echo "  Server packages check ho rahe hain..."
npm install --no-audit --no-fund --loglevel=error || { read -p "  npm install fail hua. Enter..."; exit 1; }

URL="$(node db/find-db.js)"
TRY=0
while [ -z "$URL" ] && [ $TRY -lt 3 ]; do
  TRY=$((TRY+1))
  echo ""
  echo "  PostgreSQL password chahiye ('postgres' user ka, PostgreSQL 18 install karte waqt rakha tha)."
  echo "  Type karte waqt kuch dikhega nahi. Bina password ke DEMO chalana ho to bas Enter."
  read -s -p "  Password: " PGPW; echo ""
  [ -z "$PGPW" ] && break
  URL="$(PG_TRY_PASSWORD="$PGPW" node db/find-db.js)"
  [ -z "$URL" ] && echo "  ✗ Ye password sahi nahi laga."
done

cd "$ROOT/client"
if [ -n "$URL" ]; then
  MODE=full
  cd "$ROOT/server"
  grep -v '^DATABASE_URL=\|^PUBLIC_URL=\|^CLIENT_URL=' .env > .env.tmp
  { echo "DATABASE_URL=$URL"; echo "PUBLIC_URL=http://localhost:4000"; echo "CLIENT_URL=http://localhost:5173"; cat .env.tmp; } > .env; rm .env.tmp
  echo "  ✓ Database mil gaya → poora system chalega."
  node db/init.js || { read -p "  Tables nahi ban payi. Enter..."; exit 1; }
  if [ ! -f .seeded ]; then node db/seed.js && touch .seeded; else node db/samples.js; fi
  node src/index.js > "$ROOT/server.log" 2>&1 &
  SERVER_PID=$!
  trap 'kill $SERVER_PID 2>/dev/null' EXIT
  cd "$ROOT/client"
  echo "VITE_API_URL=http://localhost:4000" > .env
else
  MODE=demo
  echo "  ! Database login nahi mila → DEMO mode (sample data)."
fi

echo "  App packages install ho rahe hain (pehli baar 1-2 min)..."
npm install --no-audit --no-fund --loglevel=error || { read -p "  npm install fail hua. Enter..."; exit 1; }
( sleep 5; open "http://localhost:5173" ) &
echo ""
echo "  ✓ Browser me khul raha hai: http://localhost:5173"
[ "$MODE" = full ] && echo "    Login: owner@suryaurja.in / solar123"
echo "  Band karna ho to is window me Ctrl + C."
echo ""
if [ "$MODE" = full ]; then npx vite --port 5173 --strictPort; else npx vite --mode demo --port 5173 --strictPort; fi
