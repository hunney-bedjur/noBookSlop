/*
 * noBookSlop: traditional-imprint allow-list for signal D5 (spec §3.4).
 * Matched case-insensitively against the whole publisher name; only the words in houseWords may follow the imprint.
 * Per marketplace; `common` applies everywhere. Extend with releases; keep each entry an imprint
 * or publisher name, never an author. The list is not complete: a publisher that is missing costs a book the credit
 * and counts for nothing against it.
 */
(function (NBS) {
  NBS.IMPRINTS = Object.freeze({
    houseWords: ['books', 'book', 'publishing', 'publishers', 'publisher', 'publications', 'publication', 'press', 'group', 'house', 'digital', 'ebooks',
      'india', 'uk', 'usa', 'us', 'australia', 'canada', 'ireland', 'international', 'global', 'ltd', 'limited', 'pvt', 'private', 'inc', 'llc', 'llp', 'plc', 'co', 'company', '&', 'and',
      'children', "children's", 'childrens', 'classics', 'modern', 'fiction', 'nonfiction', 'non-fiction', 'paperbacks', 'education', 'academic', 'professional', 'reference', 'business', 'random'],
    common: [
      'Penguin', 'Penguin Random House', 'Random House', 'Vintage', 'Viking', 'Puffin', 'Allen Lane', 'Hamish Hamilton',
      'Ebury', 'Bantam', 'Doubleday', 'Knopf', 'Crown', 'HarperCollins', 'Harper', 'HarperOne', 'William Morrow',
      'Hachette', 'Little, Brown', 'Orion', 'Orbit', 'Hodder', 'Headline', 'Simon & Schuster', 'Macmillan',
      'Pan Macmillan', 'Picador', 'Tor', "St. Martin's", 'Bloomsbury', 'Scholastic', 'Faber', 'Canongate',
      'Oxford University Press', 'Cambridge University Press', 'Princeton University Press', 'MIT Press',
      'Yale University Press', 'Harvard University Press', 'Wiley', 'McGraw Hill', 'McGraw-Hill', 'Pearson',
      "O'Reilly", 'Springer', 'Routledge', 'DK', 'Dorling Kindersley', 'Lonely Planet', 'Rough Guides', "Fodor's",
      'National Geographic', 'Usborne', 'Walker Books', 'Chronicle Books', 'Abrams', 'Workman', 'Ten Speed Press',
      // added in v0.3.1 (review A3, F-05)
      'Fourth Estate', '4th Estate', 'William Collins', 'HarperVoyager', 'Harper Perennial', 'John Murray', 'Sphere', 'Abacus', 'Virago', 'Piatkus', 'Quercus', 'Sceptre', 'Gollancz', 'Weidenfeld & Nicolson',
      'Profile Books', 'Atlantic Books', 'Granta', "Serpent's Tail", 'Icon Books', 'Oneworld', 'Verso', 'Pluto Press', 'Bodley Head', 'Jonathan Cape', 'Chatto & Windus', 'Harvill Secker', 'Hutchinson Heinemann',
      'Vermilion', 'Rider', 'Arrow', 'Corgi', 'Transworld', 'Michael Joseph', 'Ladybird', 'Particular Books', 'Pelican', 'Portfolio', 'Avery', 'Riverhead', 'Dutton', 'Putnam', 'Berkley', 'Ballantine', 'Del Rey', 'Pantheon', 'Anchor', 'Schocken', 'Dial Press', 'Delacorte',
      'Scribner', 'Atria', 'Gallery Books', 'Free Press', 'Avid Reader', 'W. W. Norton', 'Liveright', 'Basic Books', 'PublicAffairs', 'Farrar, Straus and Giroux', 'Henry Holt', 'Flatiron', 'Tordotcom', 'Grove Press', 'Atlantic Monthly Press', 'Mariner', 'Houghton Mifflin Harcourt', 'Beacon Press', 'New Directions', 'Graywolf', 'Melville House', 'Europa Editions', 'Pushkin Press', 'Tin House', 'Soho Press', 'Kensington', 'Sourcebooks', 'Andrews McMeel', 'Hay House', 'Shambhala', 'Harriman House', 'Kogan Page', 'Berrett-Koehler', 'Harvard Business Review Press',
      'Wordsworth Editions', 'Dover', 'Everyman', "Everyman's Library", 'Phaidon', 'Taschen', 'Thames & Hudson', 'Laurence King', 'Quarto', 'Mitchell Beazley', 'Octopus', 'Kyle Books', 'Viz Media', 'Yen Press', 'Kodansha', 'Dark Horse', 'Image Comics', 'DC Comics', 'Marvel',
      'Manning', 'No Starch Press', 'Packt', 'Apress', 'CRC Press', 'Elsevier', 'Academic Press', 'Morgan Kaufmann', 'Addison-Wesley', 'Prentice Hall', 'Cengage', 'Palgrave Macmillan', 'Taylor & Francis', 'De Gruyter', 'Brill', 'Polity', 'Edward Elgar', 'World Scientific', 'Pragmatic Bookshelf',
      'Stanford University Press', 'University of Chicago Press', 'Columbia University Press', 'University of California Press', 'Duke University Press', 'Cornell University Press', 'Johns Hopkins University Press', 'Edinburgh University Press', 'Manchester University Press',
    ],
    'amazon.in': [
      'Rupa', 'Westland', 'Juggernaut', 'Aleph', 'Speaking Tiger', 'Jaico', 'Hay House', 'Manjul', 'Fingerprint',
      'Prakash Books', 'Roli Books', 'Niyogi Books', 'Zubaan', 'Seagull', 'Tranquebar', 'Context', 'Eka',
      'Rajkamal', 'Vani Prakashan', 'Penguin Swadesh', 'HarperCollins India', 'Pan Macmillan India', 'Arihant',
      'S. Chand', 'Bloomsbury India', 'Sage', 'Tara Books', 'Pratham Books', 'Hachette India',
      // added in v0.3.1 (review A3, F-05)
      'Orient BlackSwan', 'Orient Longman', 'Permanent Black', 'Yoda Press', 'Navayana', 'LeftWord', 'Tulika', 'Karadi Tales', 'Duckbill', 'Katha', 'Eklavya', 'Wonder House', 'Om Books', 'Maple Press', 'Dreamland', 'Amar Chitra Katha', 'Campfire', 'Bloomsbury Academic India',
      'Sahitya Akademi', 'National Book Trust', 'Publications Division', 'NCERT', 'Lokbharti Prakashan', 'Rajpal & Sons', 'Prabhat Prakashan', 'Bharatiya Jnanpith', 'Hind Pocket Books', 'Diamond Pocket Books', 'Gita Press', 'Motilal Banarsidass', 'Munshiram Manoharlal', 'Mehta Publishing House', 'Manohar', 'Primus Books', 'Popular Prakashan', 'Mapin', 'Embassy Books', 'Harper Business', 'PHI Learning', 'Oswaal', 'Disha', 'MTG Learning Media', 'LexisNexis', 'Eastern Book Company', 'Taxmann', 'Universal Law Publishing', 'Jaypee Brothers',
    ],
  });
})(globalThis.NBS);
