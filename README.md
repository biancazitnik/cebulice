# Čebulice

Stran za izbor čebulic: Cloudflare Worker (`src/index.js`), statična stran (`public/`) in baza D1.

- Ponudba in količine: `src/ponudba.json`. `zaloga` je začetno število paketov, `vPaketu` število čebulic v paketu; oddana povpraševanja se odštejejo sama. `null` pomeni, da količina še ni vpisana.
- Slike: `public/slike/`.
- Preklic povpraševanja: v tabeli `povprasevanja` nastavi `preklicano = 1`, količina se sprosti.
- V Cloudflare je potrebna skrivnost `RESEND_API_KEY`. Naslov za obvestila je v bazi, tabela `nastavitve`, ključ `obvestila_na`.
- Če mail ni bil poslan, je razlog v `povprasevanja.mail_napaka`.
- Lokalno: `npm i`, `npx wrangler d1 migrations apply cvetlice --local`, `npm run dev`.
