import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privatnost · ExamPrep", description: "Koje podatke ExamPrep sprema, tko ih vidi i kako ih možete obrisati." };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-3 border-t-2 border-line pt-6"><h2 className="text-xl font-extrabold">{title}</h2>{children}</section>;
}

/** Public, so it can be read before signing in. Keep it true: change it together with what the app stores or who can see it. */
export default function PrivacyPage() {
  const contact = process.env.CONTACT_EMAIL;
  return <main className="mx-auto max-w-2xl space-y-8 px-6 py-10 leading-relaxed">
    <Link href="/" className="inline-flex min-h-11 items-center font-semibold text-accent underline">Natrag u ExamPrep</Link>
    <header className="space-y-3">
      <h1 className="text-4xl font-extrabold tracking-tight">Privatnost</h1>
      <p>ExamPrep je studentski projekt za vježbanje ispitnih pitanja. Ovdje piše koje podatke spremamo, tko ih vidi i kako ih možete obrisati.</p>
    </header>
    <Section title="Što spremamo">
      <ul className="list-disc space-y-2 pl-5">
        <li><strong>Račun:</strong> ime i adresu e-pošte. Uz prijavu Googleom spremamo i oznaku vašeg Google računa, a lozinku od Googlea ne dobivamo. Uz prijavu lozinkom spremamo samo njezin zaštićeni zapis iz kojeg se lozinka ne može pročitati.</li>
        <li><strong>Učenje:</strong> upisane kolegije, odgovore, rezultate, raspored ponavljanja, omiljena pitanja i plan učenja.</li>
        <li><strong>Sadržaj koji dodate:</strong> pitanja, cjeline, materijale, prijedloge izmjena i prijave pogrešaka.</li>
        <li><strong>Postavke izgleda:</strong> uz račun i u pregledniku kojim se koristite.</li>
      </ul>
      <p>Koristimo jedan kolačić, koji pamti da ste prijavljeni. Nema oglasa ni alata za praćenje.</p>
    </Section>
    <Section title="Zašto">
      <p>Podaci nam trebaju samo da biste mogli vježbati i pratiti svoj napredak, što je usluga koju ste zatražili izradom računa. Ne prodajemo ih i ne koristimo ni za što drugo.</p>
    </Section>
    <Section title="Tko ih vidi">
      <ul className="list-disc space-y-2 pl-5">
        <li>Vaši odgovori i napredak u aplikaciji prikazuju se samo vama. Vlasnici kolegija i moderatori vide samo zbrojeve, na primjer koliki je dio odgovora na neko pitanje bio točan.</li>
        <li>Uz sadržaj koji napišete drugi članovi kolegija mogu vidjeti vaše ime.</li>
        <li>Osobe koje održavaju ExamPrep imaju pristup bazi podataka, ali joj pristupaju samo radi održavanja.</li>
      </ul>
      <p>Aplikacija radi na uslugama tvrtki Vercel, Microsoft (Azure) i Neon, a prijavu Googleom omogućuje Google. One mogu obrađivati podatke i izvan Europske unije te bilježe tehničke podatke o posjetima, kao što je IP adresa.</p>
    </Section>
    <Section title="Koliko dugo i kako ih obrisati">
      <p>Podatke čuvamo dok imate račun. Račun možete sami obrisati: prijavite se i otvorite <strong>Postavke → Račun → Obriši račun</strong>.</p>
      <p>Time se odmah i trajno brišu vaše ime, e-pošta, odgovori i napredak. Pitanja i drugi sadržaj koji ste dodali ostaju kolegiju, ali bez vašeg imena. U sigurnosnim kopijama baze obrisani podaci ostaju još neko vrijeme, dok ih ne zamijene novije kopije.</p>
    </Section>
    <Section title="Vaša prava">
      <p>Možete zatražiti uvid u svoje podatke, njihovu kopiju, ispravak ili brisanje te uložiti prigovor na obradu.{contact && <> Pišite na <a className="font-semibold text-accent underline" href={`mailto:${contact}`}>{contact}</a>.</>}</p>
      <p>Ako smatrate da s vašim podacima ne postupamo ispravno, možete se obratiti Agenciji za zaštitu osobnih podataka (<a className="font-semibold text-accent underline" href="https://azop.hr">azop.hr</a>).</p>
    </Section>
  </main>;
}
