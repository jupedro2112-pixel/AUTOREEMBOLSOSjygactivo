// #260 SOPORTE CON IA — una fila por mensaje del cliente que el bot miró. `messageId` único = turno entre instancias.
// En modo aprendizaje guarda qué HABRÍA contestado el bot y qué contestó el agente, para comparar. Se borra sola a los 30 días.
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  messageId: { type: String, required: true, unique: true },
  userId: { type: String, required: true },
  username: { type: String, default: '' },
  mode: { type: String, default: 'learn' },           // learn | suggest | reply
  question: { type: String, default: '' },
  kind: { type: String, default: 'claimed' },         // claimed | ai | learned | handoff | complaint | ignore | skipped | error
  draft: { type: String, default: '' },               // lo que contestó / habría contestado el bot
  reason: { type: String, default: '' },              // motivo del pase a una persona, del salteo o del error
  sent: { type: Boolean, default: false },            // true = salió al cliente
  agentAnswer: { type: String, default: '' },         // lo que contestó una persona después
  agentName: { type: String, default: '' },
  agentAt: { type: Date, default: null },
  sugStatus: { type: String, default: '' },           // #260k modo PROPONER: '' | open | note (sin sugerencia: solo el aviso) | sent | edited | discarded | ignored | stale
  sugDraft: { type: String, default: '' },            // #260l lo que se le sugirió al agente
  sugNote: { type: String, default: '' },             // por qué se lo deja al agente / aviso
  sugClose: { type: Boolean, default: false },        // al enviarla, el panel cierra el chat
  sugBy: { type: String, default: '' },
  sugAt: { type: Date, default: null },
  sugText: { type: String, default: '' },             // lo que mandó el agente cuando la editó
  clientAfter: { type: String, default: '' },        // #260x lo primero que escribió el cliente DESPUÉS de la respuesta (aceptada / editada / del agente)
  afterKind: { type: String, default: '' },          // '' | ok (conforme) | bad (reclamó / repitió / no entendió) | other
  bonusDato: { type: Boolean, default: false },     // #266b la respuesta era la frase del bono PROPIO de ese cliente: no es un dato general (no enseña ni cuenta para 'dominada')
  moneyDato: { type: String, default: '' },          // #260z16 el dato real que respaldaba la frase de plata propuesta ("carga de $5.000 acreditada hace 5 min"): solo monto y tiempo
  ask: { type: Boolean, default: false },            // #260z23 lo propuesto / enviado era una PREGUNTA al cliente para entender qué necesita
  topicSame: { type: String, default: '' },          // #260z16 lo que opinó el control de tema: yes | no | unsure | error
  learnedAt: { type: Date, default: null },           // #260d: el par pregunta–respuesta ya se mandó a aprender (una sola vez)
  createdAt: { type: Date, default: Date.now }
});
schema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });
schema.index({ userId: 1, createdAt: -1 });
schema.index({ sugText: 1, createdAt: -1 }, { partialFilterExpression: { sugText: 'marcada como incorrecta' }, name: 'sb_marked' }); // #260z8: las marcadas "estuvo mal" (pocas) sin recorrer todo
schema.index({ agentAt: 1 }); // #260s: el manual y el barrido de pares buscan por la fecha de la respuesta del agente
module.exports = mongoose.models.SupportBotLog || mongoose.model('SupportBotLog', schema);
