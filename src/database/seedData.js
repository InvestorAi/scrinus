/**
 * SCRINUS Reference Data
 * The public-domain Bible translations bundled with the product (the offline
 * Bible itself — real product content, not sample data).
 *
 * Production rule (2026-12-04): a fresh install starts EMPTY. There is no
 * seeded library content — no songs, no service plans, no presentations, no
 * custom scriptures, no media. Churches add their own real content.
 */

export const SEED_BIBLES = [
  {
    // Every IndexedDB store uses keyPath 'id' — a seed row without one makes
    // put() throw and aborts the whole seed transaction (audit 2026-12-04).
    id: 'WEB',
    code: 'WEB',
    name: 'World English Bible',
    language: 'English',
    isDefault: true,
    copyright: 'Public Domain'
  },
  {
    id: 'KJV',
    code: 'KJV',
    name: 'King James Version',
    language: 'English',
    isDefault: false,
    copyright: 'Public Domain'
  }
];

export const SEED_VERSES = [
  // John
  {
    id: 'v_john_3_16',
    book: 'John',
    chapter: 3,
    verse: 16,
    reference: 'John 3:16',
    translation: 'WEB',
    text: 'For God so loved the world, that he gave his one and only Son, that whoever believes in him should not perish, but have eternal life.'
  },
  {
    id: 'v_john_3_17',
    book: 'John',
    chapter: 3,
    verse: 17,
    reference: 'John 3:17',
    translation: 'WEB',
    text: 'For God didn’t send his Son into the world to judge the world, but that the world should be saved through him.'
  },
  {
    id: 'v_john_1_1',
    book: 'John',
    chapter: 1,
    verse: 1,
    reference: 'John 1:1',
    translation: 'WEB',
    text: 'In the beginning was the Word, and the Word was with God, and the Word was God.'
  },
  {
    id: 'v_john_14_6',
    book: 'John',
    chapter: 14,
    verse: 6,
    reference: 'John 14:6',
    translation: 'WEB',
    text: 'Jesus said to him, "I am the way, the truth, and the life. No one comes to the Father, except through me."'
  },
  {
    id: 'v_john_10_10',
    book: 'John',
    chapter: 10,
    verse: 10,
    reference: 'John 10:10',
    translation: 'WEB',
    text: 'The thief only comes to steal, kill, and destroy. I came that they may have life, and may have it abundantly.'
  },

  // Romans
  {
    id: 'v_rom_8_28',
    book: 'Romans',
    chapter: 8,
    verse: 28,
    reference: 'Romans 8:28',
    translation: 'WEB',
    text: 'We know that all things work together for good for those who love God, to those who are called according to his purpose.'
  },
  {
    id: 'v_rom_8_31',
    book: 'Romans',
    chapter: 8,
    verse: 31,
    reference: 'Romans 8:31',
    translation: 'WEB',
    text: 'What then shall we say about these things? If God is for us, who can be against us?'
  },
  {
    id: 'v_rom_10_17',
    book: 'Romans',
    chapter: 10,
    verse: 17,
    reference: 'Romans 10:17',
    translation: 'WEB',
    text: 'So faith comes by hearing, and hearing by the word of God.'
  },
  {
    id: 'v_rom_12_1',
    book: 'Romans',
    chapter: 12,
    verse: 1,
    reference: 'Romans 12:1',
    translation: 'WEB',
    text: 'Therefore I urge you, brothers, by the mercies of God, to present your bodies a living sacrifice, holy, acceptable to God, which is your spiritual service.'
  },
  {
    id: 'v_rom_12_2',
    book: 'Romans',
    chapter: 12,
    verse: 2,
    reference: 'Romans 12:2',
    translation: 'WEB',
    text: 'Don’t be conformed to this world, but be transformed by the renewing of your mind, so that you may prove what is the good, well-pleasing, and perfect will of God.'
  },

  // Psalms
  {
    id: 'v_ps_23_1',
    book: 'Psalms',
    chapter: 23,
    verse: 1,
    reference: 'Psalm 23:1',
    translation: 'WEB',
    text: 'The Lord is my shepherd; I shall lack nothing.'
  },
  {
    id: 'v_ps_23_2',
    book: 'Psalms',
    chapter: 23,
    verse: 2,
    reference: 'Psalm 23:2',
    translation: 'WEB',
    text: 'He makes me lie down in green pastures. He leads me beside still waters.'
  },
  {
    id: 'v_ps_23_3',
    book: 'Psalms',
    chapter: 23,
    verse: 3,
    reference: 'Psalm 23:3',
    translation: 'WEB',
    text: 'He restores my soul. He guides me in the paths of righteousness for his name’s sake.'
  },
  {
    id: 'v_ps_23_4',
    book: 'Psalms',
    chapter: 23,
    verse: 4,
    reference: 'Psalm 23:4',
    translation: 'WEB',
    text: 'Even though I walk through the valley of the shadow of death, I will fear no evil, for you are with me. Your rod and your staff, they comfort me.'
  },
  {
    id: 'v_ps_91_1',
    book: 'Psalms',
    chapter: 91,
    verse: 1,
    reference: 'Psalm 91:1',
    translation: 'WEB',
    text: 'He who dwells in the secret place of the Most High will rest in the shadow of the Almighty.'
  },
  {
    id: 'v_ps_100_1',
    book: 'Psalms',
    chapter: 100,
    verse: 1,
    reference: 'Psalm 100:1',
    translation: 'WEB',
    text: 'Shout for joy to the Lord, all you lands!'
  },
  {
    id: 'v_ps_119_105',
    book: 'Psalms',
    chapter: 119,
    verse: 105,
    reference: 'Psalm 119:105',
    translation: 'WEB',
    text: 'Your word is a lamp to my feet, and a light for my path.'
  },

  // Isaiah
  {
    id: 'v_isa_40_31',
    book: 'Isaiah',
    chapter: 40,
    verse: 31,
    reference: 'Isaiah 40:31',
    translation: 'WEB',
    text: 'But those who wait for the Lord will renew their strength. They will mount up with wings like eagles. They will run, and not be weary. They will walk, and not faint.'
  },
  {
    id: 'v_isa_41_10',
    book: 'Isaiah',
    chapter: 41,
    verse: 10,
    reference: 'Isaiah 41:10',
    translation: 'WEB',
    text: 'Don’t you be afraid, for I am with you. Don’t be dismayed, for I am your God. I will strengthen you. Yes, I will help you. Yes, I will uphold you with the right hand of my righteousness.'
  },

  // Hebrews
  {
    id: 'v_heb_11_1',
    book: 'Hebrews',
    chapter: 11,
    verse: 1,
    reference: 'Hebrews 11:1',
    translation: 'WEB',
    text: 'Now faith is the assurance of things hoped for, proof of things not seen.'
  },
  {
    id: 'v_heb_11_6',
    book: 'Hebrews',
    chapter: 11,
    verse: 6,
    reference: 'Hebrews 11:6',
    translation: 'WEB',
    text: 'Without faith it is impossible to be well pleasing to him, for he who comes to God must believe that he exists, and that he is a rewarder of those who seek him.'
  },
  {
    id: 'v_heb_12_2',
    book: 'Hebrews',
    chapter: 12,
    verse: 2,
    reference: 'Hebrews 12:2',
    translation: 'WEB',
    text: 'Looking to Jesus, the author and perfecter of faith, who for the joy that was set before him endured the cross, despising its shame, and has sat down at the right hand of the throne of God.'
  },

  // Philippians
  {
    id: 'v_phil_4_13',
    book: 'Philippians',
    chapter: 4,
    verse: 13,
    reference: 'Philippians 4:13',
    translation: 'WEB',
    text: 'I can do all things through Christ, who strengthens me.'
  },
  {
    id: 'v_phil_4_6',
    book: 'Philippians',
    chapter: 4,
    verse: 6,
    reference: 'Philippians 4:6',
    translation: 'WEB',
    text: 'In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God.'
  },
  {
    id: 'v_phil_4_7',
    book: 'Philippians',
    chapter: 4,
    verse: 7,
    reference: 'Philippians 4:7',
    translation: 'WEB',
    text: 'And the peace of God, which surpasses all understanding, will guard your hearts and your thoughts in Christ Jesus.'
  },

  // 2 Corinthians
  {
    id: 'v_2cor_5_7',
    book: '2 Corinthians',
    chapter: 5,
    verse: 7,
    reference: '2 Corinthians 5:7',
    translation: 'WEB',
    text: 'For we walk by faith, not by sight.'
  },
  {
    id: 'v_2cor_12_9',
    book: '2 Corinthians',
    chapter: 12,
    verse: 9,
    reference: '2 Corinthians 12:9',
    translation: 'WEB',
    text: 'He has said to me, "My grace is sufficient for you, for my power is made perfect in weakness."'
  },

  // Proverbs
  {
    id: 'v_prov_3_5',
    book: 'Proverbs',
    chapter: 3,
    verse: 5,
    reference: 'Proverbs 3:5',
    translation: 'WEB',
    text: 'Trust in the Lord with all your heart, and don’t lean on your own understanding.'
  },
  {
    id: 'v_prov_3_6',
    book: 'Proverbs',
    chapter: 3,
    verse: 6,
    reference: 'Proverbs 3:6',
    translation: 'WEB',
    text: 'In all your ways acknowledge him, and he will make your paths straight.'
  },

  // Genesis
  {
    id: 'v_gen_1_1',
    book: 'Genesis',
    chapter: 1,
    verse: 1,
    reference: 'Genesis 1:1',
    translation: 'WEB',
    text: 'In the beginning, God created the heavens and the earth.'
  },
  {
    id: 'v_gen_1_3',
    book: 'Genesis',
    chapter: 1,
    verse: 3,
    reference: 'Genesis 1:3',
    translation: 'WEB',
    text: 'God said, "Let there be light," and there was light.'
  },

  // Matthew
  {
    id: 'v_matt_6_33',
    book: 'Matthew',
    chapter: 6,
    verse: 33,
    reference: 'Matthew 6:33',
    translation: 'WEB',
    text: 'But seek first God’s Kingdom and his righteousness; and all these things will be given to you as well.'
  },
  {
    id: 'v_matt_28_19',
    book: 'Matthew',
    chapter: 28,
    verse: 19,
    reference: 'Matthew 28:19',
    translation: 'WEB',
    text: 'Go and make disciples of all nations, baptizing them in the name of the Father and of the Son and of the Holy Spirit.'
  }
];
