# Pesara app

Expo (React Native) phone app. Android first; iOS builds from the same code.

## Run it

```bash
npm install
cp .env.example .env    # add the Supabase URL and publishable key
npm start               # scan the QR code with Expo Go on your phone
```

## Checks

```bash
npm run typecheck
npm test
```

## Layout

- `src/app/` screens (Expo Router). `index`, `sign-in`, `verify` are for signed-out users; `(app)/` is for signed-in users.
- `src/lib/` Supabase client, auth, phone number helpers, secure session storage.
- `src/components/ui.tsx` buttons, fields, cards, logo mark.
- `src/theme.ts` brand colours.
