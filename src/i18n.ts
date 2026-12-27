import type { LanguageId } from "./languages";

/** The interface follows the sign language: LSM reads in Spanish, ASL in English. Spanish text is the key. */
export const ENGLISH: Record<string, string> = {
  "De frente": "Front", "Tres cuartos": "Three quarters", "De lado": "Side", "Como señante": "As signer",
  Masculino: "Male", Femenino: "Female", Persona: "Signer",
  "Conectando…": "Connecting…", Escuchando: "Listening", "Oigo tu voz…": "Hearing you…", "Descargando el dictado…": "Downloading dictation…",
  "Toca el micrófono otra vez para activar el dictado.": "Tap the microphone again to start dictation.",
  "Permite el micrófono para hablar.": "Allow the microphone to speak.",
  "No se pudo dictar. Revisa tu conexión o prueba en Chrome o Safari.": "Dictation failed. Check your connection or try Chrome or Safari.",
  "No se pudo dictar. Revisa tu conexión.": "Dictation failed. Check your connection.",
  "Este navegador te oye pero no escribe nada. Prueba en Chrome o Safari.": "This browser hears you but writes nothing. Try Chrome or Safari.",
  "El dictado se cierra solo. Cierra otras pestañas que usen el micrófono o prueba en Chrome o Safari.": "Dictation keeps closing. Close other tabs using the microphone or try Chrome or Safari.",
  "El dictado se cierra solo. Cierra otras apps que usen el micrófono.": "Dictation keeps closing. Close other apps using the microphone.",
  "No se pudo usar el micrófono.": "The microphone could not be used.",
  "Enlace copiado": "Link copied", "No se pudo mostrar la persona 3D en este dispositivo.": "This device cannot show the 3D signer.",
  Lengua: "Language", Señas: "Signs", Ajustes: "Settings", Vista: "View", Velocidad: "Speed", "Acercar mano": "Zoom on hand",
  "Ninguna seña ha sido revisada por personas sordas. No sustituye a una persona intérprete.": "No sign has been reviewed by Deaf people. It does not replace an interpreter.",
  "Escribe una frase": "Type a sentence", Texto: "Text", Señar: "Sign", Hablar: "Speak", Detener: "Stop", Pronunciar: "Say aloud",
  "Al hablar, tu navegador puede enviar el audio a sus servidores.": "When you speak, your browser may send the audio to its servers.",
  "Cargando…": "Loading…", Cerrar: "Close", "Cerrar ajustes": "Close settings", "Voz alta": "Read aloud", Compartir: "Share",
  "Señas a texto y voz · Beta": "Signs to text and speech · Beta", "Señas disponibles": "Available signs", Buscar: "Search", "Sin resultados": "No results",
  "Frases comunes": "Common phrases", Palabras: "Words", Números: "Numbers", Letras: "Letters",
  Pictogramas: "Pictograms", Lista: "List", Atrás: "Back", Inicio: "All", Grupos: "Groups", "Grupos léxicos": "Lexical groups",
  "Personas y familia": "People & family", "Comida y bebida": "Food & drink", Animales: "Animals",
  "Casa y objetos": "Home & objects", "Cuerpo y salud": "Body & health", "Escuela y sociedad": "School & society",
  "Lugares y viajes": "Places & travel", "Naturaleza y clima": "Nature & weather", "Tiempo y calendario": "Time & calendar",
  "Colores y formas": "Colors & shapes", "Acciones y deportes": "Actions & sports", "Emociones y cualidades": "Feelings & qualities",
  Abecedario: "Alphabet",
  "Saludos y despedidas": "Greetings & farewells", Cortesía: "Courtesy", "Preguntas útiles": "Useful questions",
  "Necesidades y ayuda": "Needs & help", Familia: "Family", "Familia cercana": "Close family",
  "Familia extendida": "Extended family", "Amistad y pareja": "Friends & relationships", "Personas y edades": "People & ages",
  "Oficios y roles": "Jobs & roles", Pronombres: "Pronouns", Frutas: "Fruits", "Verduras y granos": "Vegetables & grains",
  "Platillos y comidas": "Meals & dishes", Bebidas: "Drinks", "Pan y dulces": "Bread & sweets",
  "Ingredientes y sabores": "Ingredients & flavors", "Mascotas y granja": "Pets & farm", "Animales salvajes": "Wild animals",
  Aves: "Birds", "Animales acuáticos": "Water animals", "Insectos y reptiles": "Insects & reptiles",
  "Espacios de la casa": "Rooms & house", "Muebles y descanso": "Furniture & bedding", "Cocina y mesa": "Kitchen & tableware",
  "Baño y limpieza": "Bath & cleaning", "Ropa y accesorios": "Clothing & accessories", Prendas: "Garments",
  "Calzado y accesorios": "Shoes & accessories", "Herramientas y objetos": "Tools & objects", "Cabeza y cara": "Head & face",
  "Partes del cuerpo": "Body parts", "Salud y medicina": "Health & medicine", "Sentidos y cuidado": "Senses & care",
  "Escuela y lenguaje": "School & language", "Escuela y clases": "School & classes", "Lenguaje y señas": "Language & signs",
  "Útiles y lectura": "Supplies & reading", "Ciencias, arte y música": "Science, arts & music",
  "Tecnología y medios": "Tech & media", "Dinero y trabajo": "Money & work", "Dinero y compras": "Money & shopping",
  "Trabajo y proyectos": "Work & projects", "Sociedad, ley y fe": "Society, law & faith",
  "Ciudades y regiones": "Cities & regions", "Países y mundo": "Countries & world", "Ciudad y lugares": "City & places",
  Transporte: "Transport", "Ubicación y dirección": "Location & direction", "Clima y cielo": "Weather & sky",
  "Plantas y paisajes": "Plants & landscapes", "Elementos y materiales": "Elements & materials",
  "Días de la semana": "Days of the week", "Meses y fechas": "Months & dates", "Momentos y duración": "Moments & duration",
  "Frecuencia y orden": "Frequency & order", Colores: "Colors", "Formas y medidas": "Shapes & measures",
  Movimiento: "Movement", "Hablar y saludar": "Talking & greetings", "Pensar y querer": "Thinking & wanting",
  "Pensar y saber": "Think & know", "Querer y elegir": "Want & choose", "Hacer y usar": "Making & using",
  "Crear y cambiar": "Create & change", "Tomar y mover": "Hold & move", "Abrir, cortar y fuerza": "Open, cut & force",
  "Dar y convivir": "Giving & social", "Deportes y juegos": "Sports & games", Emociones: "Emotions",
  "Alegría y calma": "Joy & calm", "Tristeza, enojo y miedo": "Sadness, anger & fear", Cualidades: "Qualities",
  Positivas: "Positive", "Difíciles y opuestas": "Difficult & opposite", "Físicas y estado": "Physical & state",
  "Cantidad y comparación": "Quantity & comparison", "Preguntas y conectores": "Questions & connectors",
  "0 al 10": "0 to 10", "11 al 99": "11 to 99", "100 y más": "100 and more", "Matemáticas y orden": "Math & ordinals",
  "Código en GitHub": "Code on GitHub", "Solo uso no comercial": "Non-commercial use only", "Licencias de terceros": "Third-party licenses",

  "Voz automática": "Auto-speak", "Leer en voz alta": "Read aloud", "Detener voz": "Stop speaking",
  "No se pudo reproducir la voz.": "Speech playback failed.",
  "Texto → Señas": "Text → Sign", "Señas → Texto": "Sign → Text", Modo: "Mode", Todo: "All",
  "Ver en 3D": "Sign in 3D", Cámara: "Camera", Video: "Video", "2 manos": "2 hands",
  "Hablando…": "Speaking…", "palabras": "words", "letras y números": "letters & numbers",
  "Señas a texto y voz": "Signs to text and speech", Depurador: "Debugger", "Compatible:": "Supported:",
  "Experimental · Haz una seña a la vez. Retira las manos de la cámara entre palabras.": "Experimental · One sign at a time. Move your hands out of view between words.",
  "Seña detectada": "Detected sign", "Mapa de mano y dedos": "Hand and finger map", "Usar cámara": "Use camera", "Elegir video": "Choose video",
  Espejo: "Mirror", "Texto reconocido": "Recognized text", Espacio: "Space", Borrar: "Delete", Limpiar: "Clear", "Usar texto": "Use text",
  "El video se procesa en tu dispositivo.": "Video is processed on your device.", "envía métricas de uso a Google.": "sends usage metrics to Google.",
  "Preparando el lector…": "Getting the reader ready…", "Video terminado": "Video finished", "Haz una seña": "Make a sign", "Baja la mano": "Lower your hand",
  "Muestra una mano": "Show a hand", "Ajusta la mano": "Adjust your hand", simulación: "simulation", "gesto con movimiento": "moving sign",
  "No se pudo leer el video.": "The video could not be read.", "No se pudo cargar el lector. Revisa tu conexión.": "The reader could not load. Check your connection.",
  "No se pudo abrir el video.": "The video could not be opened.", "No se pudo abrir la cámara. Revisa los permisos.": "The camera could not be opened. Check permissions.",

  "Depurador de mano y dedos": "Hand and finger debugger", "Probar seña (mapa 21 puntos)": "Try a sign (21-point map)",
  "Estado de dedos (MCP / PIP / DIP · distancia al pulgar)": "Finger state (MCP / PIP / DIP · thumb distance)", "Mejores coincidencias": "Best matches",
  Pulgar: "Thumb", Índice: "Index", Medio: "Middle", Anular: "Ring", Meñique: "Pinky",
  Extendido: "Extended", Curvado: "Curved", Doblado: "Bent", Cerrado: "Curled",
  Frente: "Front", "Hacia ti": "Toward you", Arriba: "Up", Abajo: "Down", Afuera: "Out", "Al costado": "Side",
  "Punta índice": "Index tip", "Punta medio": "Middle tip", "Punta anular": "Ring tip", "Punta meñique": "Pinky tip",
  "Entre índice/medio": "Between index and middle", "Sobre palma": "Across palm", "Sobre puño": "Over fist",
  Palma: "Palm", Dirección: "Direction", Mano: "Hand", Izquierda: "Left", Derecha: "Right",
  Zona: "Zone", "Cruce Í-M": "I-M Cross", Inferencia: "Inference", Cruzados: "Crossed",
  Sien: "Temple", Ojo: "Eye", Oreja: "Ear", Nariz: "Nose", Mejilla: "Cheek",
  Boca: "Mouth", Barbilla: "Chin", Cuello: "Neck", Hombro: "Shoulder", Pecho: "Chest",
};

export const translator = (lang: LanguageId) => (es: string) => (lang === "asl" ? (ENGLISH[es] ?? es) : es);

const originals = new WeakMap<Node, string>();

/** Rewrites the text a DOM subtree already holds; safe to run again after the language changes. */
export function localize(root: Element, lang: LanguageId) {
  const t = translator(lang);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const es = originals.get(node) ?? node.nodeValue ?? "";
    const trimmed = es.trim();
    if (!ENGLISH[trimmed]) continue;
    originals.set(node, es);
    node.nodeValue = es.replace(trimmed, () => t(trimmed));
  }
  for (const element of [root, ...root.querySelectorAll("[aria-label], [placeholder]")]) {
    for (const name of ["aria-label", "placeholder"]) {
      const held = element.getAttribute(name);
      const es = element.getAttribute(`data-es-${name}`) ?? held;
      if (!es || !ENGLISH[es]) continue;
      element.setAttribute(`data-es-${name}`, es);
      element.setAttribute(name, t(es));
    }
  }
}
