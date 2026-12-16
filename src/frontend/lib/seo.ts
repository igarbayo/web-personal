import type { Metadata } from 'next'
import type { Dictionary } from './types'
import { TOKENS } from './tokens.mjs'

/** Las 4 secciones del sitio, como sufijo de ruta. '' es la home. */
export const SUBPATHS = ['', '/experience', '/education', '/projects'] as const
export const LANGS = ['en', 'es', 'gl'] as const

export const SITE_URL = 'https://ignaciogarbayo.com'
export const SITE_NAME = 'Ignacio Garbayo Fernández'
const OG_IMAGE = '/me-movil-compressed.png'
const PERSON_IMAGE = '/me.webp'

/**
 * Canonical + hreflang de una página. Las URLs canónicas son siempre las
 * prefijadas por idioma: las rutas sin prefijo (`/`, `/experience/`…) son
 * puertas de entrada que apuntan a su equivalente `/en/…`.
 */
export function buildAlternates(subpath: string, lang: string) {
  return {
    canonical: `/${lang}${subpath}/`,
    languages: {
      en: `/en${subpath}/`,
      es: `/es${subpath}/`,
      gl: `/gl${subpath}/`,
      'x-default': `/en${subpath}/`,
    },
    // `<link rel="alternate" type="text/markdown" href="/llms.txt">` en cada
    // página: un agente que entra por cualquier URL encuentra la versión en
    // texto plano del CV sin tener que conocer la convención de `/llms.txt`.
    types: {
      'text/markdown': '/llms.txt',
    },
  }
}

/**
 * Metadata por página. Además de los `alternates`, repite el bloque `openGraph`
 * completo con `url` apuntando a la canónica de ESA página.
 *
 * Lo de repetirlo entero no es descuido: Next hace merge **superficial** de la
 * metadata, así que un `openGraph` definido en la página **reemplaza** al del
 * layout en vez de fusionarse. Definir solo `url` dejaría la página sin título,
 * descripción ni imagen en Open Graph.
 */
export function buildPageMetadata(subpath: string, lang: string, description: string): Metadata {
  return {
    alternates: buildAlternates(subpath, lang),
    openGraph: {
      title: SITE_NAME,
      description,
      type: 'profile',
      siteName: SITE_NAME,
      url: `/${lang}${subpath}/`,
      images: [{ url: OG_IMAGE, width: 600, height: 600, alt: SITE_NAME }],
    },
  }
}

/**
 * Quita el marcado de enlace de un texto: `[IGM WEB](https://…)` → `IGM WEB`.
 * Varios campos del diccionario llevan enlaces en Markdown porque la UI los
 * renderiza; en JSON-LD tienen que ser texto plano.
 */
const stripMarkdownLinks = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')

/**
 * `Organization` de schema.org a partir de un campo con enlace en Markdown:
 * `[Factorial](https://factorialhr.com/)` → nombre y `url`. Si el campo trae
 * varios enlaces (`[IGM WEB](…) ([Grupo Hotusa](…))`), la `url` es la del
 * primero, que es la entidad principal.
 */
function toOrganization(field: string) {
  const url = field.match(/\]\(([^)]+)\)/)?.[1]
  return { '@type': 'Organization', name: stripMarkdownLinks(field), ...(url ? { url } : {}) }
}

/**
 * Membresía de schema.org. Sin fecha de alta es la `Organization` a secas; con
 * ella (`since 10/2026`) se envuelve en un `OrganizationRole` con `startDate`
 * ISO (`2026-10`), el patrón de schema.org para «miembro de X desde Y».
 */
function toMembership(entry: { date: string; issuer: string }) {
  const org = toOrganization(entry.issuer)
  const [, month, year] = entry.date.match(/(\d{1,2})\/(\d{4})/) ?? []
  if (!year) return org
  return {
    '@type': 'OrganizationRole',
    memberOf: org,
    startDate: `${year}-${month.padStart(2, '0')}`,
  }
}

/**
 * Áreas de conocimiento, por delante de la lista de tecnologías de `skills`.
 * Esa lista sola son herramientas ("Docker", "R"), y lo que un grafo de
 * conocimiento necesita para situar a una persona es el campo, no el stack.
 *
 * En inglés y sin traducir, por el mismo motivo que `knowsLanguage` lleva
 * códigos: son los términos contra los que casan las entidades de schema.org.
 */
const KNOWS_ABOUT_TOPICS = [
  'Mathematics',
  'Computer Science',
  'Software Engineering',
  'Artificial Intelligence',
  'Machine Learning',
  'AI Agents',
  'Computer Vision',
  'Mathematical Optimization',
  'Statistics',
  'Distributed Systems',
  'Full Stack Development',
  'Open Source',
]

/**
 * Datos estructurados `Person` de schema.org, en el idioma de la página.
 *
 * A diferencia de `llms.txt`, esto sí lo consumen sistemas reales: el Knowledge
 * Graph de Google y los modelos con búsqueda, que llevan años parseando JSON-LD.
 * Se construye desde el diccionario, así que traduce solo y nunca se
 * desincroniza del contenido visible.
 */
export function buildPersonJsonLd(dict: Dictionary, lang: string) {
  // Dedup sin `Set`: el target del tsconfig es ES5 y spread de Set exigiría
  // `downlevelIteration`.
  const institutions = dict.education.entries
    .map((e) => e.institution)
    .filter((v, i, a) => a.indexOf(v) === i)

  // Puestos actuales: los que terminan en `{present}`, ya resuelto a la
  // palabra del idioma por `getDictionary`. Se buscan por fecha y no por
  // posición, así que el orden del diccionario da igual.
  const presentWord = TOKENS.present[lang as keyof typeof TOKENS.present] ?? TOKENS.present.en
  const current = dict.experience.entries.filter((e) => e.date.trim().endsWith(presentWord))

  // Membresías: en Certificaciones son las entradas sin fecha (Mensa,
  // Exponential) o con fecha de alta, `{since} 10/2026` (Nova). Es la misma
  // regla con la que `Certifications` decide qué pintar como fecha: un curso
  // lleva su fecha de emisión suelta, una membresía la lleva con «desde».
  const sinceWord = TOKENS.since[lang as keyof typeof TOKENS.since] ?? TOKENS.since.en
  const memberships = dict.certifications.entries.filter(
    (e) => !e.date || e.date.trim().startsWith(sinceWord)
  )

  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: dict.header.name,
    url: `${SITE_URL}/${lang}/`,
    image: `${SITE_URL}${PERSON_IMAGE}`,
    email: `mailto:${dict.header.email}`,
    description: dict.meta.description,
    ...(current.length > 0
      ? {
          jobTitle: current.map((e) => stripMarkdownLinks(e.title)),
          worksFor: current.map((e) => toOrganization(e.company)),
        }
      : {}),
    ...(memberships.length > 0 ? { memberOf: memberships.map(toMembership) } : {}),
    alumniOf: institutions.map((name) => ({
      '@type': 'CollegeOrUniversity',
      name: stripMarkdownLinks(name),
    })),
    knowsAbout: [...KNOWS_ABOUT_TOPICS, ...dict.skills.categories.flatMap((c) => c.items)],
    // Códigos BCP-47, no los nombres del diccionario: allí el mismo idioma
    // cambia de nombre según la página ("English", "Inglés", "Inglés") y para
    // una máquina el código es inequívoco.
    knowsLanguage: [...LANGS],
    sameAs: [dict.header.github, dict.header.linkedin, dict.header.devpost],
  }
}

/**
 * Serializa el JSON-LD para meterlo en un `<script>`. Escapar `<` es
 * obligatorio: un `</script>` dentro de una cadena del diccionario cerraría la
 * etiqueta antes de tiempo, y con ella se abriría un XSS.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
