import type { LanguageId } from "./languages";

/** Everyday sentences made of signs the dictionary already has; test/phrases.test.ts keeps them that way. */
export const PHRASES: Record<LanguageId, string[]> = {
  lsm: [
    "Hola", "Buenos días", "Buenas tardes", "Buenas noches", "¿Cómo estás?", "Muy bien, gracias", "Gracias",
    "Por favor", "Adiós", "¿Cómo te llamas?", "Mucho gusto", "No entiendo", "¿Me puedes ayudar?", "Necesito ayuda",
    "¿Dónde está el baño?", "Quiero agua", "Tengo hambre", "Te quiero", "Estoy aprendiendo señas",
  ],
  asl: [
    "Hello", "Good morning", "Good afternoon", "Good night", "How are you?", "Thank you", "Please",
    "You're welcome", "Sorry", "Goodbye", "What is your name?", "Nice to meet you", "Can you help me?",
    "I need help", "Where is the bathroom?", "I want water", "I am hungry", "I love you", "See you tomorrow",
    "I am deaf", "Are you deaf?", "Call a doctor", "What time is it?",
  ],
};
