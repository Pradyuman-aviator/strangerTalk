export type Question = { ask: string; options: string[] }

const q = (ask: string, ...options: string[]): Question => ({ ask, options })

const byTopic: Record<string, Question[]> = {
  cp: [
    q('First thing you do when stuck for 30 minutes?', 'Read the editorial', 'Take a walk', 'Stay stuck proudly', 'Submit anyway'),
    q('Pick one to delete forever', 'Segment trees', 'DP on trees', 'Geometry', 'Bit tricks'),
    q('Contest at 8 pm. When do you log in?', '7:30, tea ready', '7:59', '8:20', 'I upsolve tomorrow'),
    q('Your language?', 'C++', 'Java', 'Python', 'Rust, and I will tell you why'),
    q('Worst verdict?', 'Wrong answer on test 2', 'Time limit on test 97', 'Hacked', 'Idle rating'),
  ],
  opensource: [
    q('Your first pull request was...', 'A typo fix', 'A real bug', 'Still in review', 'Yet to happen'),
    q('Maintainer has been silent for 2 weeks. You...', 'Ping politely', 'Start another PR', 'Lose hope', 'Check hourly'),
    q('Tabs or spaces?', 'Tabs', 'Spaces', 'Whatever the linter says', 'This is how friendships end'),
    q('Best part of open source?', 'The people', 'Reading great code', 'Green squares', 'Stickers'),
    q('Merge or rebase?', 'Merge', 'Rebase', 'Squash everything', 'I delete the folder and clone again'),
  ],
  music: [
    q('Song stuck in your head today?', 'Something old', 'Something new', 'An ad jingle', 'Silence, finally'),
    q('Headphones on means...', "Don't talk to me", "I'm working", 'Nothing is even playing', 'Main character time'),
    q('Pick a concert', 'Arijit Singh', 'Coldplay', 'A. R. Rahman', 'A tiny indie band'),
    q('Your 2 am playlist?', 'Sad songs', 'Lo-fi', 'Old Hindi songs', 'Loud rap'),
    q('You get the aux. The car...', 'Sings along', 'Stays polite', 'Takes it back', 'Asks for the playlist'),
  ],
  movies: [
    q('Pick a rewatch', '3 Idiots', 'Interstellar', 'Hera Pheri', 'Any Ghibli film'),
    q('Subtitles?', 'Always on', 'Never', 'Only for English', 'Only while eating chips'),
    q('A series ends badly. You...', 'Complain for years', 'Read fan endings', 'Pretend it ended earlier', 'Move on'),
    q('Best seat in the hall?', 'Last row', 'Dead centre', 'Aisle', 'My own bed'),
    q('Dubbed or original?', 'Original', 'Dubbed', 'Depends on the movie', 'The Tamil version, always'),
  ],
  gaming: [
    q('Pick one', 'Minecraft', 'Valorant', 'BGMI', 'Chess, at 3 am'),
    q('You are losing. You...', 'Lock in', 'Blame the ping', 'Blame the teammate', 'One last game'),
    q('Story mode or ranked?', 'Story', 'Ranked', 'Sandbox', 'I only watch others play'),
    q('First game you loved?', 'A mobile game', 'GTA, any of them', 'Something on a cousin’s PC', 'Snake on a Nokia'),
    q('Your role?', 'Carry', 'Support', 'Chaos', 'Reading patch notes'),
  ],
  college: [
    q('8 am class. Where are you?', 'Front row', 'Last bench', 'In bed', 'Proxy is there for me'),
    q('Mess food today was...', 'Surprisingly good', 'Edible', 'Maggi it is', 'I ordered'),
    q('One night before the exam?', 'Revising', 'Starting', 'Finding the syllabus', 'Sleeping in peace'),
    q('College would be nothing without...', 'Friends', 'The canteen', 'Fests', 'Wi-Fi'),
    q('Hostel or home?', 'Hostel', 'Home', 'Whichever I am not in', 'A flat with friends'),
  ],
  life: [
    q('What are you putting off right now?', 'Work', 'A phone call', 'Sleep', 'Everything'),
    q('Pick a superpower', 'Pause time', 'Read minds', 'Never need sleep', 'Always find parking'),
    q('Free Sunday, no phone. You...', 'Sleep', 'Go out', 'Cook', 'Panic'),
    q('Morning or night?', 'Morning', 'Night', '4 am is both', 'Neither, thanks'),
    q('Chai or coffee?', 'Chai', 'Coffee', 'Both, too much', 'Just water'),
    q('You find 500 rupees in an old jacket', 'Food', 'Save it', 'Treat a friend', 'Put it back for future me'),
  ],
}

const everything = Object.values(byTopic).flat()

/** Both browsers get the same number from the server, so both see the same question. */
export function questionFor(topic: string, seed: number, round: number): Question {
  const list = byTopic[topic] ?? everything
  return list[(seed + round) % list.length]!
}
