require('dotenv').config();
const fs = require('fs');
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder
} = require('discord.js');

// ===== CONFIG =====
const LUVI_BOT_ID = '1269481871021047891';
const LUVI_CATEGORY_ID = '1495114202375917689';

// ===== CLIENT =====
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// ===== DATA =====
let data = { players: {}, notified: {} };
if (fs.existsSync('./data.json')) {
  data = JSON.parse(fs.readFileSync('./data.json'));
}
let { players, notified } = data;

function save() {
  fs.writeFileSync('./data.json', JSON.stringify({ players, notified }, null, 2));
}

// ===== PARSER =====
function parseCooldown(text) {
  if (!text) return null;
  if (text.toLowerCase().includes('ready')) return 0;

  let total = 0;
  const h = text.match(/(\d+)h/);
  const m = text.match(/(\d+)m/);
  const s = text.match(/(\d+)s/);

  if (h) total += parseInt(h[1]) * 3600000;
  if (m) total += parseInt(m[1]) * 60000;
  if (s) total += parseInt(s[1]) * 1000;

  return total > 0 ? total : null;
}

// ===== READY =====
client.on('clientReady', async () => {
  console.log(`✅ Logged in as ${client.user.tag}`);

  setTimeout(async () => {
    await client.user.setPresence({
      activities: [{ name: 'I am Vegapunk!' }],
      status: 'online'
    });
  }, 2000);

  startLoop();
});

// ===== COMMANDS =====
const commands = [
  new SlashCommandBuilder().setName('test').setDescription('Test bot'),
  new SlashCommandBuilder().setName('cd').setDescription('Cooldown help'),
  new SlashCommandBuilder().setName('stamina').setDescription('Stamina help'),
  new SlashCommandBuilder().setName('toggleassistant').setDescription('Toggle assistant')
].map(c => c.toJSON());

// ===== INTERACTIONS =====
client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const id = interaction.user.id;

  if (!players[id]) {
    players[id] = {
      stamina: 50,
      lastTick: Date.now(),
      cooldowns: {},
      raid: { active: false, members: {} },
      channel: interaction.channel.id,
      autoAssistant: true
    };
  }

  const p = players[id];
  p.channel = interaction.channel.id;

  if (interaction.commandName === 'test') {
    return interaction.reply('✅ Lilith working');
  }

  if (interaction.commandName === 'cd') {
    return interaction.reply('Run @Luvi cd to sync cooldowns');
  }

  if (interaction.commandName === 'stamina') {
    return interaction.reply('Run /stamina or @Luvi cd');
  }

  if (interaction.commandName === 'toggleassistant') {
    p.autoAssistant = !p.autoAssistant;
    save();
    return interaction.reply(`Assistant: ${p.autoAssistant ? 'ON' : 'OFF'}`);
  }
});

// ===== LUVI LISTENER =====
client.on('messageCreate', async message => {

  if (message.author.id !== LUVI_BOT_ID) return;
  if (message.channel.parentId !== LUVI_CATEGORY_ID) return;

  let text = '';

  if (message.content) text += message.content + '\n';

  for (const e of message.embeds) {
    if (e.title) text += e.title + '\n';
    if (e.description) text += e.description + '\n';
    e.fields?.forEach(f => text += `${f.name}: ${f.value}\n`);
    if (e.footer?.text) text += e.footer.text + '\n';
  }

  // replies
  if (message.reference) {
    try {
      const ref = await message.channel.messages.fetch(message.reference.messageId);
      if (ref?.content) text += ref.content + '\n';
    } catch {}
  }

  console.log('📥 LUVI:\n', text);

  const user = message.mentions.users.first();
  if (!user) return;

  const id = user.id;

  if (!players[id]) {
    players[id] = {
      stamina: 50,
      lastTick: Date.now(),
      cooldowns: {},
      raid: { active: false, members: {} },
      channel: message.channel.id,
      autoAssistant: true
    };
  }

  const p = players[id];
  p.channel = message.channel.id;

  // ===== STAMINA =====
  const s = text.match(/(\d+)\/50/);
  if (s) {
    p.stamina = parseInt(s[1]);
    p.lastTick = Date.now();
  }

  // ===== COOLDOWNS =====
  text.split('\n').forEach(line => {
    const m = line.match(/(.+?)[:\-]\s*(.+)/);
    if (!m) return;

    const key = m[1].toLowerCase().replace(/[^a-z0-9]/g,'_');
    const time = parseCooldown(m[2]);

    if (time !== null) {
      p.cooldowns[key] = time === 0 ? 0 : Date.now() + time;
    }
  });

  // ===== RAID =====
  if (text.includes('Party Members')) {
    p.raid = { active: true, members: {} };

    text.split('\n').forEach(line => {
      const u = line.match(/<@(\d+)>/);
      if (!u) return;

      const uid = u[1];

      if (line.includes('Ready to Attack')) {
        p.raid.members[uid] = { readyAt: Date.now() };
      }

      const f = line.match(/\((\d+)m\s*(\d+)s\)/);
      if (f) {
        const ms = (parseInt(f[1])*60 + parseInt(f[2]))*1000;
        p.raid.members[uid] = { readyAt: Date.now() + ms };
      }
    });
  }

  if (text.includes('Raid Victory')) {
    p.raid = { active: false, members: {} };
  }

  save();
});

// ===== LOOP =====
function startLoop() {
  setInterval(() => {
    const now = Date.now();

    for (const id in players) {
      const p = players[id];
      const ch = client.channels.cache.get(p.channel);
      if (!ch) continue;

      if (!notified[id]) notified[id] = {};

      // cooldowns
      for (const k in p.cooldowns) {
        if (p.cooldowns[k] <= now && !notified[id][k]) {
          ch.send(`<@${id}> 🔔 ${k.replace(/_/g,' ')} ready`);
          notified[id][k] = true;
        }
        if (p.cooldowns[k] > now) notified[id][k] = false;
      }

      // stamina
      if (p.stamina >= 50 && !notified[id].stamina) {
        ch.send(`<@${id}> ⚡ stamina full`);
        notified[id].stamina = true;
      }
      if (p.stamina < 50) notified[id].stamina = false;

      // raid
      if (p.raid.active) {
        for (const uid in p.raid.members) {
          const m = p.raid.members[uid];
          if (m.readyAt <= now && !notified[uid]?.raid) {
            ch.send(`<@${uid}> ⚔️ ready to attack`);
            if (!notified[uid]) notified[uid] = {};
            notified[uid].raid = true;
          }
        }
      }
    }

    save();
  }, 60000);
}

// ===== START =====
(async () => {
  const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);

  await rest.put(
    Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID),
    { body: commands }
  );

  console.log('✅ Commands registered');

  client.login(process.env.TOKEN);
})();
