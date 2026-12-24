#!/usr/bin/env python3
"""
A fake Denon receiver, to try software without a real one. Needs only Python 3.9 or newer.

    python3 fake_denon.py                    like an AVR-X1400H, and opens its front panel in your browser
    python3 fake_denon.py --list             show all models
    python3 fake_denon.py --model avr-x3900h start as another model (the panel can switch too)
    python3 fake_denon.py --model home-150   a HEOS speaker without a receiver

It answers on the hostname and IP address of this computer: HTTP, Telnet, HEOS and discovery, as
far as the model has them. Everything works both ways: a command changes the front panel, and a button
or knob on the panel is reported like a real receiver does it. You can also type commands, see 'help'.

Sources: Denon's protocol documents, the HEOS CLI specification 1.14, the owner's manual of the
AVR-X1400H and newer models, and answers of real receivers recorded by the projects denonavr and
ha_denonavr_plus (AVC-X3900H). Not everything is documented: ../../docs/api-sources.md
tells what comes from where. Commands that the plugin never sends are not simulated, and logged as unknown.
These points are guesses:
  - PWON leaves the main zone off if another zone already keeps the receiver on.
  - Commands also work in standby. No source tells what choosing an input does there, so --standby-input
    and the front panel can change that: keep (only the input changes, the default), wake (the zone also switches on)
    or ignore.
  - UP and DOWN change the volume by 0.5, and by 1 in zone 2 and 3.
  - PWON is answered with ZMON too, and ZMON and ZMOFF with the power of the whole receiver.
  - A volume above the limit that is set in the receiver becomes that limit.
  - Starting HEOS music selects the input NET, but does not switch the receiver on.
  - HEOS music stops when all zones are off.
  - HEOS tells the address of a player (`ip`). The document does not have it, recordings do.
  - The line MVMAX after the volume. No document that was read has it, other projects do.
  - The HEOS volume is the same number as the volume of the receiver.
  - A HEOS speaker only has HEOS and its description page, starts with volume 30, and reports a change that changes nothing
    just like a real change. None of this comes from a recording of a real speaker.
  - Which texts the display shows. Its layout and indicators do come from the manual.
  - The AVR-X1800H and the models of 2026 use the same input codes as Denon's document of 2022.
    Only the AVC-X3900H is confirmed by a recording.
  - Every model has the front panel of the AVR-X1400H. The biggest models hide the buttons behind a door.
  - Every model has one subwoofer, and takes half steps for its level. Without a playing signal, a choice on the front
    panel, it tells no level and ignores a new one. UP and DOWN change it by 0.5. Only an AVR-X1700H is recorded (project denonavr): it tells no level then.
  - Every model with AppCommand.xml here knows the question GetChLevel. Other questions about levels are not simulated.
  - Every model says "Denon" or "Marantz" when a program searches the network for it.
AppCommand.xml, the other HTTP interface of newer models, only reports the names and use of the inputs, and the subwoofer level.
The owner of this receiver renamed the Media Player to Apple TV, and does not use AUX2 and PHONO.
"""
import argparse
import asyncio
import json
import math
import re
import socket
import struct
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from collections import deque
from urllib.parse import unquote

# ---- Models ----

NAMES = {
    "SAT/CBL": "CBL/SAT", "TV/CBL": "TV/CBL", "BD": "Blu-ray", "GAME": "Game", "MPLAY": "Media Player",
    "TV": "TV Audio", "TUNER": "Tuner", "PHONO": "Phono", "BT": "Bluetooth", "NET": "Network",
    "IRADIO": "Internet Radio", "USB/IPOD": "iPod/USB", "SERVER": "Media Server", "FAVORITES": "Favorites",
    "SPOTIFY": "Spotify", "PANDORA": "Pandora", "SIRIUSXM": "SiriusXM", "LASTFM": "Last.fm", "FLICKR": "Flickr",
    "HDRADIO": "HD Radio", "SOURCE": "Source",
}
# Codes that select a part of another input. They work as a command, but the knob skips them.
SUB_INPUTS = set("""USB USB/IPOD IPD IRP FVP IRADIO SERVER FAVORITES SPOTIFY PANDORA SIRIUSXM LASTFM FLICKR
                    RHAPSODY NAPSTER""".split())

NET_2010 = "NET/USB RHAPSODY NAPSTER PANDORA LASTFM FLICKR FAVORITES IRADIO SERVER USB/IPOD USB IPD"
NET_2012 = "NET PANDORA SIRIUSXM LASTFM FLICKR FAVORITES IRADIO SERVER USB/IPOD USB IPD IRP FVP"
NET_2014 = "NET PANDORA SIRIUSXM SPOTIFY LASTFM FLICKR FAVORITES IRADIO SERVER USB/IPOD USB IPD IRP FVP"
HEOS_INPUTS = "SAT/CBL DVD BD GAME AUX1 AUX2 MPLAY CD TUNER NET TV BT PHONO USB IRADIO"
INPUTS_2022 = "SAT/CBL MPLAY BD GAME1 AUX1 AUX2 TV CD PHONO TUNER NET BT USB IRADIO"
MORE_AUX = " AUX3 AUX4 AUX5 AUX6 AUX7"

# web: what the model does with HTTP
#   lite       2016 and later: port 80 refuses, port 8080 has the short status pages
#   full       before 2016: everything on port 80
#   undefined  a web server that does not know the status pages
#   none       no web server
#   speaker    a HEOS speaker without a receiver: no status pages and no Telnet
# keys: 0 no menu and player keys, 1 without INFO, 2 all but fast forward and rewind, 3 all
# player: False if the player keys (NS94 and others) are gone, and only HEOS controls the music.
#   Denon's documents have these keys up to 2015, and no longer in 2019. Assumed: they went with the models of 2019.
#   The models from 2022 also have no DVD input, and call the input GAME "GAME1".


def model(name, year, inputs, web, zones=2, no_sound=0, keys=3, zone_volume=True, player=True, led="green"):
    return {"name": name, "year": year, "inputs": inputs.split(), "web": web, "zones": zones, "heos": web in ("lite", "speaker"),
            "speaker": web == "speaker",
            "no_sound": no_sound, "keys": keys, "zone_volume": zone_volume, "player": player, "led": led,
            "sleep_zones": [] if year < 2010 or web == "speaker" else [1] if name == "AVR-3312" else list(range(1, zones + 1)),
            "brand": "Marantz" if name[:2] in ("NR", "SR") else "Denon"}


MODELS = {entry["name"].lower().replace(" ", "-"): entry for entry in [
    model("AVR-4806", 2005, "DVD PHONO CD TUNER VDP TV DBS VCR-1 VCR-2 VCR-3 V.AUX CDR/TAPE", "none", 3, 99, 0),
    model("AVR-4308", 2008, "DVD PHONO CD TUNER HDP TV/CBL SAT VCR DVR V.AUX NET/USB XM HDRADIO DAB IPOD USB",
          "none", 3, 99, 1),
    model("AVR-4810", 2009, "DVD PHONO CD TUNER HDP TV/CBL SAT VCR DVR V.AUX NET/USB XM HDRADIO DAB IPOD USB",
          "undefined", 3, 99, 1),
    model("AVR-4311", 2010, "DVD PHONO CD TUNER BD TV SAT/CBL DVR GAME V.AUX DOCK SIRIUS HDRADIO IPOD " + NET_2010,
          "full", 3, 99, 1),
    model("AVR-3312", 2011, "DVD PHONO CD TUNER BD TV SAT/CBL DVR GAME GAME2 V.AUX DOCK HDRADIO IPOD " + NET_2010
          + " IRP FVP", "full", 3, 99, 1),
    model("AVR-1713", 2012, "DVD TUNER BD TV SAT/CBL MPLAY GAME AUX1 " + NET_2012, "full", 2, 0, 0, False),
    model("AVR-3313", 2012, "DVD PHONO CD TUNER BD TV SAT/CBL MPLAY GAME AUX1 AUX2 HDRADIO " + NET_2012, "full", 3, 0, 2),
    model("AVR-4520", 2012, "DVD PHONO CD TUNER BD TV SAT/CBL MPLAY GAME AUX1 AUX2 AUX3 AUX4 AUX5 AUX6 AUX7 HDRADIO "
          + NET_2014, "full", 3),
    model("AVR-X2000", 2013, "DVD CD TUNER BD TV SAT/CBL MPLAY GAME AUX1 " + NET_2014.replace("LASTFM ", ""), "full"),
    model("NR1604", 2013, "SAT/CBL DVD BD GAME AUX1 AUX2 MPLAY CD TUNER TV " + NET_2014 + " M-XPORT", "full"),
    model("AVR-X1100W", 2014, "SAT/CBL DVD BD GAME AUX1 MPLAY TUNER TV BT " + NET_2014, "full"),
    model("AVR-X4100W", 2014, "SAT/CBL DVD BD GAME AUX1 AUX2 MPLAY CD TUNER TV BT PHONO " + NET_2014, "full", 3),
    model("AVR-X1400H", 2017, "SAT/CBL DVD BD GAME AUX1 MPLAY TV TUNER NET BT USB IRADIO", "lite"),
    model("SR6012", 2017, HEOS_INPUTS, "lite"),
    model("AVR-X4500H", 2018, HEOS_INPUTS, "lite", 3),
    model("AVC-X8500H", 2018, HEOS_INPUTS + MORE_AUX, "lite", 3),
    model("AVC-X3700H", 2020, HEOS_INPUTS, "lite", player=False),
    model("AVR-X1700H", 2021, "SAT/CBL MPLAY BD GAME AUX1 AUX2 TV PHONO TUNER NET BT USB IRADIO", "lite", player=False),
    model("AVR-S970H", 2022, INPUTS_2022, "lite", player=False),
    model("AVR-X2800H", 2022, INPUTS_2022, "lite", player=False),
    model("AVR-X3800H", 2022, INPUTS_2022, "lite", player=False, led="white"),
    model("AVR-X1800H", 2023, "SAT/CBL MPLAY BD GAME1 AUX1 AUX2 TV PHONO TUNER NET BT USB IRADIO", "lite", player=False),
    model("AVR-X4800H", 2023, INPUTS_2022 + " GAME2", "lite", 3, player=False, led="white"),
    model("AVR-A1H", 2023, INPUTS_2022 + " GAME2" + MORE_AUX, "lite", 3, player=False, led="white"),
    model("AVC-A10H", 2024, INPUTS_2022 + " GAME2" + MORE_AUX, "lite", 3, player=False, led="white"),
    model("AVR-S980H", 2026, INPUTS_2022, "lite", player=False),
    model("AVR-X2900H", 2026, INPUTS_2022, "lite", player=False, led="white"),
    model("AVR-X3900H", 2026, INPUTS_2022, "lite", player=False, led="white"),
    model("HEOS 1", 2014, "NET", "speaker", 1, keys=0, player=False, led="white"),
    model("Home 150", 2020, "NET", "speaker", 1, keys=0, player=False, led="white"),
]}

WEB = {"none": {}, "undefined": {80: "undefined"}, "full": {80: "full", 8080: "description"},
       "lite": {80: "forbidden", 8080: "lite", 60006: "description"}, "speaker": {60006: "description"}}
DESCRIPTION = {"full": (8080, "/description.xml"), "lite": (60006, "/upnp/desc/aios_device/aios_device.xml"),
               "speaker": (60006, "/upnp/desc/aios_device/aios_device.xml")}

# What the owner changed in the menu of the receiver: a new name, and inputs that are not used
RENAMED = {"MPLAY": "Apple TV"}
HIDDEN = {"AUX2", "PHONO"}
# The names that Deviceinfo.xml and the status pages use, from recordings of real receivers
SOURCE_NAMES = {"SAT/CBL": "CBL/SAT", "BD": "Blu-ray", "TV": "TV AUDIO", "MPLAY": "Media Player", "NET": "NETWORK", "BT": "Bluetooth",
                "USB/IPOD": "iPod/USB", "IRADIO": "Internet Radio", "SERVER": "Media Server", "FAVORITES": "Favorites", "FLICKR": "Flickr",
                "PANDORA": "Pandora", "SIRIUSXM": "SiriusXM", "LASTFM": "Last.fm", "SPOTIFY": "SpotifyConnect", "HDRADIO": "HD Radio"}
FAVORITES = ["Radio 1", "Jazz FM", "Morning Playlist"]

STANDBY_INPUT = ("keep", "wake", "ignore")      # what choosing an input can do in standby

MENU_KEYS = {
    "MNCUP": "Cursor Up", "MNCDN": "Cursor Down", "MNCLT": "Cursor Left", "MNCRT": "Cursor Right",
    "MNENT": "Enter", "MNRTN": "Back", "MNOPT": "Option", "MNINF": "Info", "MNMEN ON": "Setup", "MNMEN OFF": "Setup Off",
}
PLAYER_KEYS = {"NS94": "Play/Pause", "NS9A": "Play", "NS9B": "Pause", "NS9C": "Stop", "NS9D": "Next", "NS9E": "Previous",
               "NS9F": "Fast Forward", "NS9G": "Rewind"}


def sound_modes(entry):
    """
    The modes that Denon's documents let you choose on this model. test/fixtures/sound-modes.json has the documents.
    Guess: a model without a document has the modes of the documented models around it. What a receiver does with a mode
    that it does not have is not documented. Here it is unknown: no answer, and nothing changes.
    """
    year = entry["year"]
    modes = ["STEREO", "DIRECT", "PURE DIRECT"]
    if entry["speaker"]:
        return []
    if year >= 2011:
        modes = ["MOVIE", "MUSIC", "GAME"] + modes
    if year >= 2014:
        modes += ["AUTO"]
    if 2010 <= year < 2014 or year >= 2022:
        modes += ["STANDARD"]
    modes += (["5CH STEREO", "7CH STEREO"] if year < 2008 else ["7CH STEREO"] if year < 2010 else ["MCH STEREO"])
    modes += ["DOLBY DIGITAL", "DTS SURROUND", "ROCK ARENA", "JAZZ CLUB", "MONO MOVIE", "MATRIX", "VIDEO GAME"]
    if 2008 <= year < 2022 or entry["name"] in ("AVR-A1H", "AVC-A10H"):
        modes += ["VIRTUAL"]
    if year < 2011 or entry["name"] == "AVR-4520":
        modes += ["WIDE SCREEN", "SUPER STADIUM", "CLASSIC CONCERT"]
    if entry["name"] in WITH_AURO:
        modes += ["AURO3D", "AURO2DSURR"]
    if entry["name"] in WITHOUT_PURE_DIRECT:
        modes.remove("PURE DIRECT")
    return modes


# Documented for the AVR-X4200W with an upgrade, and for the AVR-X3800H, X4800H and A1H. Assumed for the others.
WITH_AURO = {"AVR-X4500H", "AVC-X8500H", "AVR-X3800H", "AVR-X4800H", "AVR-A1H", "AVC-A10H", "AVR-X3900H"}
# Documented for the smallest models outside North America (AVR-1713, AVR-X1200W, AVR-X1600H). Assumed for the ones like them.
# The document of 2022 marks Pure Direct for all models, with the note that it is only for North America. They have it here.
WITHOUT_PURE_DIRECT = {"AVR-1713", "AVR-X1100W", "AVR-X1400H", "AVR-X1700H", "AVR-X1800H"}


def sound_format(mode, year):
    """
    What the receiver reports after a mode is chosen. The documents have no answer like MSMOVIE, only the names of formats.
    Guess: which format belongs to which mode. This is for stereo sound, and every input keeps the same mode.
    """
    if mode in ("MOVIE", "MUSIC", "GAME", "STANDARD", "DOLBY DIGITAL"):
        if year >= 2016:
            return "DOLBY AUDIO-DSUR"
        return "DOLBY SURROUND" if year >= 2014 else {"MUSIC": "DOLBY PL2 M", "GAME": "DOLBY PL2 G"}.get(mode, "DOLBY PL2 C")
    if mode == "DTS SURROUND":
        return "NEURAL:X" if year >= 2014 else "DTS NEO:6 C"
    return mode


# Factory settings from the manual of the AVR-X1400H: input and volume 40
QUICK_SELECT = {"1": "SAT/CBL", "2": "BD", "3": "MPLAY", "4": "NET"}


def quick_selects(year, web):
    """
    How many Quick Select buttons the main zone has, and the other zones. Documented for models of 2005 (none), 2008 (three),
    2010 to 2015, 2019 and 2022 (five). Guess: the other models are like the ones around them.
    """
    return (0, 0) if year < 2008 or web == "speaker" else (3, 0) if year < 2010 else (5, 5)


for entry in MODELS.values():
    entry["quick"] = quick_selects(entry["year"], entry["web"])

SERIAL = "FAKE0001"

for entry in MODELS.values():
    entry["all_zone"] = not entry["speaker"] and (entry["year"] >= 2013 or entry["name"] == "AVR-4520")      # All Zone Stereo


def device_uuid():
    """Every serial number gives another device in the network."""
    return "uuid:" + str(uuid.uuid5(uuid.NAMESPACE_DNS, SERIAL + ".fake-denon"))


HELP = """
  on / off              vol 45 (or 45.5)       up / down
  mute / unmute         input CD               quick 1
  z2 on, z2 vol 30      the same for zone 2 (or z3)
  play / pause / stop   HEOS music
  unplug / plug         lose and restore the network connection
  model avr-x3900h      become another model
  status                show the state
  MV45, SIGAME, ...     any command of Denon's protocol
  quit
"""


history = deque(maxlen=200)
watchers = set()        # called after every change, to update the front panel


def log(source, text, kind="info"):
    """kind: info, error, or question for the ones that only ask for the state"""
    history.append({"time": time.strftime("%H:%M:%S"), "source": source, "text": text, "kind": kind,
                    "id": history[-1]["id"] + 1 if history else 1})
    if kind != "question" or log.verbose:
        print(f"{time.strftime('%H:%M:%S')}  {source:<7} {text}", flush=True)
    changed()


log.verbose = False


def changed():
    for watcher in watchers:
        watcher()


# CVSW 00. The lowest level is CVSW 38, -12 dB.
SUBWOOFER_OFF = -50.0


class Receiver:
    """The state of the receiver, and the commands of Denon's "AVR control protocol"."""

    standby_input = "keep"      # what choosing an input does in standby: keep, wake or ignore

    def __init__(self, model):
        self.model = model
        self.no_sound = model["no_sound"]
        first = "SAT/CBL" if "SAT/CBL" in model["inputs"] else model["inputs"][0]
        # A speaker is always on
        self.zones = {number: {"power": model["speaker"], "mute": False, "input": first, "volume": 30.0}
                      for number in range(1, model["zones"] + 1)}
        self.play_state = "stop"        # of HEOS
        self.unreported = False         # changed since the last log_state()
        self.sound_mode = "STEREO"
        self.preset = 1
        self.subwoofer = {}             # level in dB for each input, 0 if it is not here
        # Settings of the receiver's own menu
        self.limit = None               # 60, 70, 80 or None
        self.signal = True              # False: nothing is playing, so there is no subwoofer level
        self.network_standby = True     # False: the network is off in standby
        self.decibels = False           # how the display shows the volume
        # Quick Select
        # What is saved under every Quick Select, which one is active (0 is none), and the input it selected
        self.saved = {number: {button: {"input": code, "volume": 40.0} for button, code in QUICK_SELECT.items() if code in model["inputs"]}
                      for number in self.zones}
        self.quick = {number: 0 for number in self.zones}
        self.quick_input = {}
        # Sound modes
        self.chosen_mode = "STEREO"     # self.sound_mode is what it reports, this is only for the front panel
        # Sleep timer
        # Minutes until a zone goes off. Denon's documents have SLP from 2010 on. The one of the AVR-3312 has it for the main
        # zone only. For models without a document it is assumed to work for all zones.
        self.sleep = {}                 # the end for each zone, if there is a timer
        # Dynamic Volume
        # Denon's documents: no Dynamic Volume in 2008, DAY, EVE and NGT without OFF in 2010 and 2011, and LIT, MED, HEV and OFF
        # from 2012 on. Guess: the AVR-4810 of 2009 does not have it, and DAY, EVE and NGT start as OFF.
        self.dynamic_volumes = ([] if model["year"] < 2010 or model["speaker"] else ["DAY", "EVE", "NGT"] if model["year"] < 2012
                                else ["OFF", "LIT", "MED", "HEV"])
        self.dynamic_volume = {}        # for each input, as the owner's manuals say. OFF if it is not here
        # All Zone Stereo
        self.all_zone = False           # All Zone Stereo
        self.all_zone_input = None      # the input that it gave to the other zones
        self.all_zone_start = "on"      # see ALL_ZONE_START
        self.notice = {"id": 0, "text": ""}     # short text on the display
        self.on_lines = lambda lines: None        # changes, for all Telnet connections
        self.on_heos = lambda name, message: None

    # All Zone Stereo (MNZST). Documented: the commands and answers, the sound mode, that the other zones get the input of
    # the main zone, that it ends when the main zone goes off, and that only two sound modes can be chosen.
    # Guesses: it does nothing in standby, another input of the main zone also goes to the zones that are on, zones stay on
    # with that input when it ends, the order of the events, and which models have it without a document of their own (all
    # from 2013) or know the question MNZST? (from 2015). No source tells if it switches on zones that are off, so the
    # front panel can change that: on (only zones that are on, the default), all (it starts the others too) or
    # refuse (nothing happens, for HDMI Audio Out set to TV).
    ALL_ZONE_START = ("on", "all", "refuse")

    def change_all_zone(self, on):
        if not self.zones[1]["power"] or (on and self.all_zone_start == "refuse"):
            return []
        command = "MNZST ON" if on else "MNZST OFF"
        if on == self.all_zone:
            return [command]
        self.all_zone = on
        self.notify("All Zone Stereo " + ("On" if on else "Off"))
        return [command, "MSALL ZONE STEREO" if on else "MS" + self.sound_mode,
                *(self.start_all_zone(self.all_zone_start == "all") if on else [])]

    def start_all_zone(self, start):
        """Give the other zones the input of the main zone. Returns the events of the ones that change."""
        lines = []
        self.all_zone_input = self.zones[1]["input"]
        for number, zone in list(self.zones.items())[1:]:
            if not zone["power"] and start:
                zone["power"] = True
                lines.append(f"Z{number}ON")
            if zone["power"] and zone["input"] != self.all_zone_input:
                zone["input"] = self.all_zone_input
                lines.append(f"Z{number}{self.all_zone_input}")
        return lines

    def follow_all_zone(self, lines):
        """What All Zone Stereo does after a command that changed the main zone. Returns all events."""
        if self.all_zone and not self.zones[1]["power"]:
            self.all_zone = False
            return ["MNZST OFF", *lines]
        if self.all_zone and self.zones[1]["input"] != self.all_zone_input:
            return [*lines, *self.start_all_zone(False)]
        return lines

    def system_on(self):
        return any(zone["power"] for zone in self.zones.values())

    def sleep_minutes(self, number):
        """What is left of the sleep timer, rounded up. 0 if there is none."""
        return max(1, math.ceil((self.sleep[number] - time.monotonic()) / 60)) if number in self.sleep else 0

    def ended_timers(self):
        """The commands that the ended sleep timers stand for: a guess, as the messages at the end are not documented."""
        return ["ZMOFF" if number == 1 else f"Z{number}OFF" for number, end in self.sleep.items() if end <= time.monotonic()]

    def input_code(self, code):
        """The models from 2022 accept GAME, but report GAME1."""
        return "GAME1" if code == "GAME" and "GAME1" in self.model["inputs"] else code

    def input_name(self, code):
        if code in ("GAME1", "GAME2"):
            return f"Game {code[-1]}" if "GAME2" in self.model["inputs"] else "Game"
        if code in RENAMED:
            return RENAMED[code]
        return "HEOS Music" if code == "NET" and self.model["heos"] else NAMES.get(code, code)

    def notify(self, text):
        self.notice = {"id": self.notice["id"] + 1, "text": text}
        changed()

    def log_state(self):
        if self.unreported:
            self.unreported = False
            log("state", " | ".join(self.describe()))

    def describe(self):
        rows = []
        for number, zone in self.zones.items():
            volume = ("fixed" if not self.has_volume(number) else
                      "none" if zone["volume"] == self.no_sound else f"{zone['volume']:g}")
            rows.append(f"zone {number}: {'ON ' if zone['power'] else 'off'} input {zone['input']}, volume {volume}"
                        + (", muted" if zone["mute"] else ""))
        if self.model["heos"]:
            rows.append(f"HEOS: {self.play_state}")
        return rows

    def has_volume(self, number):
        return number == 1 or self.model["zone_volume"]

    @staticmethod
    def digits(volume):
        """40 -> '40', 40.5 -> '405'"""
        return f"{int(volume):02d}" + ("5" if volume % 1 else "")

    def subwoofer_level(self):
        return self.subwoofer.get(self.zones[1]["input"], 0.0)

    def step(self, volume, up, size):
        if volume == 99:
            return 0.0 if up else 99.0
        if not up and volume == 0:
            return float(self.no_sound)
        return min(98.0, max(0.0, volume + (size if up else -size)))

    def set_heos_sound(self, volume=None, mute=None):
        """Volume or mute, through HEOS (0 to 100) or a key of a speaker"""
        main = self.zones[1]
        if not self.model["speaker"]:
            if volume is not None:
                self.execute("MV" + self.digits(min(volume, 98)))
            if mute is not None:
                self.execute("MUON" if mute else "MUOFF")
        else:
            main["volume"] = main["volume"] if volume is None else float(min(100, max(0, volume)))
            main["mute"] = main["mute"] if mute is None else mute
            self.unreported = True
            self.send_heos_sound()
        self.log_state()

    def send_heos_sound(self):
        main = self.zones[1]
        self.on_heos("player_volume_changed", f"pid=1&level={self.heos_level()}&mute={'on' if main['mute'] else 'off'}")

    def heos_level(self):
        volume = self.zones[1]["volume"]
        return 0 if volume == self.no_sound else int(volume)

    def execute(self, command):
        """Returns the answer as a list of lines, or None if the command is unknown."""
        if self.model["speaker"]:
            return None
        if command.endswith("?"):
            return self.query(command)
        before = json.dumps([self.zones, self.play_state])
        volume = (self.zones[1]["volume"], self.zones[1]["mute"])
        subwoofer = self.subwoofer_level()
        lines = self.change(command)
        # Point B to D of the documents: every input has its own levels, and they are only told if they are different
        if lines and re.match("SI|MSQUICK", command) and self.signal and self.subwoofer_level() != subwoofer:
            lines = [*lines, "CVSW " + self.digits(self.subwoofer_level() + 50)]
        if lines:
            lines = self.follow_all_zone(lines)
            self.on_lines(lines)
            ended = self.end_quick_selects()
            if ended:
                self.on_lines(ended)
        main = self.zones[1]
        # A guess: a zone that goes off loses its timer without a message about it
        self.sleep = {number: end for number, end in self.sleep.items() if self.zones[number]["power"]}
        if (main["volume"], main["mute"]) != volume:
            self.send_heos_sound()
        if self.play_state == "play" and not self.system_on() and lines and lines[-1] == "PWSTANDBY":
            self.set_play_state("stop")
        self.unreported = self.unreported or json.dumps([self.zones, self.play_state]) != before
        return lines

    def query(self, command):
        main = self.zones[1]
        answers = {
            "PW?": "PWON" if self.system_on() else "PWSTANDBY",
            "ZM?": "ZMON" if main["power"] else "ZMOFF",
            "SI?": "SI" + main["input"],
            "MU?": "MUON" if main["mute"] else "MUOFF",
            "MV?": "MV" + self.digits(main["volume"]),
            "MS?": "MS" + self.sound_mode,
        }
        # Quick Select
        quick = self.quick_command(command)
        if quick:
            return [f"{quick[0]}{self.quick[quick[1]]}"]
        # Sound modes
        # Sleep timer
        match = re.fullmatch(r"(?:Z([23]))?SLP\?", command)
        if match:
            number = int(match[1] or 1)
            if number not in self.model["sleep_zones"]:
                return None
            # Not documented: this could also be the time that was set
            minutes = self.sleep_minutes(number)
            return [command[:-1] + (f"{minutes:03d}" if minutes else "OFF")]
        # Dynamic Volume
        if command == "PSDYNVOL ?" and self.dynamic_volumes:
            return ["PSDYNVOL " + self.dynamic_volume.get(main["input"], "OFF")]
        # All Zone Stereo
        if command == "MNZST?" and self.model["all_zone"] and self.model["year"] >= 2015:
            return ["MNZST ON" if self.all_zone else "MNZST OFF"]
        if command == "MS?" and self.all_zone:
            return ["MSALL ZONE STEREO"]
        if command == "MV?" and self.model["heos"]:
            return [answers[command], f"MVMAX {self.limit or 98}"]
        if command in answers:
            return [answers[command]]
        if command == "CV?":        # the end mark is there since 2014
            levels = ["CVFL 50", "CVFR 50", "CVSW " + self.digits(self.subwoofer_level() + 50)] if self.signal else []
            return levels + ["CVEND"] * (self.model["year"] >= 2014)
        match = re.fullmatch(r"Z([23])(MU)?\?", command)
        zone = match and self.zones.get(int(match[1]))
        if not zone:
            return None
        name = "Z" + match[1]
        if match[2]:
            return [name + ("MUON" if zone["mute"] else "MUOFF")]
        return ([name + ("ON" if zone["power"] else "OFF"), name + zone["input"]]
                + ([name + self.digits(zone["volume"])] if self.model["zone_volume"] else []))

    def change(self, command):
        main = self.zones[1]
        if command == "PWON":
            if self.system_on():
                return ["PWON"]
            main["power"] = True
            return ["PWON", "ZMON"]
        if command == "PWSTANDBY":
            for zone in self.zones.values():
                zone["power"] = False
            return ["PWSTANDBY"]
        if self.all_zone and re.match(r"MS(?!QUICK|SMART|STEREO$|MCH STEREO$)", command):
            return []       # the owner's manual allows only these two during All Zone Stereo
        key = self.key_name(command)
        if key:
            self.notify(key)
            return [command] if command.startswith("MNMEN") else []
        if command.startswith("MS") and command[2:] in sound_modes(self.model):
            # Point F or G of the documents: first the old mode is told, and then the new one
            self.chosen_mode = command[2:]
            before, self.sound_mode = "MS" + self.sound_mode, sound_format(self.chosen_mode, self.model["year"])
            command = "MS" + self.sound_mode
            self.notify(self.chosen_mode.title())
            return [command] if before == command else [before, command]

        # Quick Select
        quick = self.quick_command(command)
        if quick:
            return self.use_quick_select(command, *quick[1:])
        # Sound modes
        # Sleep timer
        match = re.fullmatch(r"(?:Z([23]))?SLP(OFF|\d{3})", command)
        if match:
            number = int(match[1] or 1)
            minutes = 0 if match[2] == "OFF" else int(match[2])
            if number not in self.model["sleep_zones"] or (match[2] != "OFF" and not 1 <= minutes <= 120):
                return None
            if not self.zones[number]["power"]:     # a guess, no document tells what happens in standby
                return []
            self.sleep.pop(number, None)
            if minutes:
                self.sleep[number] = time.monotonic() + minutes * 60
            self.notify(f"Sleep {f'{minutes}min' if minutes else 'Off'}")
            return [command]
        # Dynamic Volume
        match = re.fullmatch(r"PSDYNVOL (\w+)", command)
        if match:
            if match[1] not in self.dynamic_volumes:
                return None
            # The owner's manuals say that Direct does not allow a change. Guess: no answer then, and Pure Direct is the same.
            if self.sound_mode in ("DIRECT", "PURE DIRECT"):
                return []
            self.dynamic_volume[main["input"]] = match[1]
            self.notify(f"D.Volume {match[1].title()}")
            return [command]
        # All Zone Stereo
        if command in ("MNZST ON", "MNZST OFF") and self.model["all_zone"]:
            return self.change_all_zone(command == "MNZST ON")
        match = re.fullmatch(r"(ZM|Z2|Z3)(ON|OFF)", command)
        if match:
            zone = self.zones.get(1 if match[1] == "ZM" else int(match[1][1]))
            if not zone:
                return None
            was_on = self.system_on()
            zone["power"] = match[2] == "ON"
            now_on = self.system_on()
            if match[1] != "ZM":
                self.notify(f"Zone{match[1][1]} {match[2].title()}")
            return [command] + ([] if was_on == now_on else ["PWON" if now_on else "PWSTANDBY"])

        match = re.fullmatch(r"(Z[23])?MU(ON|OFF)", command)
        if match:
            zone = self.zones.get(int(match[1][1]) if match[1] else 1)
            if not zone:
                return None
            zone["mute"] = match[2] == "ON"
            return [command]

        match = re.fullmatch(r"CVSW (?:(UP|DOWN)|(\d\d)(5?))", command)
        if match:
            if match[1]:
                level = min(12.0, max(-12.0, self.subwoofer_level() + (0.5 if match[1] == "UP" else -0.5)))
            else:
                level = int(match[2]) + (0.5 if match[3] else 0.0) - 50
            if not -12 <= level <= 12 and level != SUBWOOFER_OFF:
                return None
            if not self.signal:
                return []
            self.subwoofer[main["input"]] = level
            self.notify("Subwoofer off" if level == SUBWOOFER_OFF else f"Subwoofer {level:+.1f}dB")
            return ["CVSW " + self.digits(level + 50)]

        match = re.fullmatch(r"(MV|Z[23])(UP|DOWN|\d\d5?)", command)
        if match:
            is_main = match[1] == "MV"
            zone = self.zones.get(1 if is_main else int(match[1][1]))
            if not zone or (not is_main and len(match[2]) == 3 and match[2].isdigit()):
                return None         # zone 2 and 3 have no half steps
            if not is_main and not self.model["zone_volume"]:
                return None
            if match[2] in ("UP", "DOWN"):
                volume = self.step(zone["volume"], match[2] == "UP", 0.5 if is_main else 1)
            else:
                volume = int(match[2][:2]) + (0.5 if len(match[2]) == 3 else 0.0)
                if volume > 98 and volume != self.no_sound:
                    return None
            if is_main and self.limit and volume != self.no_sound:
                volume = min(volume, self.limit)
            zone["volume"] = float(volume)
            if not is_main:
                self.notify(f"Zone{match[1][1]} Vol {volume:g}")
            return [match[1] + self.digits(volume)]

        match = re.fullmatch(r"(SI|Z[23])(.+)", command)
        if match:
            zone = self.zones.get(1 if match[1] == "SI" else int(match[1][1]))
            code = self.input_code(match[2])
            if zone and (code in self.model["inputs"] or (match[1] != "SI" and code == "SOURCE")):
                woken = []
                if not zone["power"] and self.standby_input == "ignore":
                    return []
                if not zone["power"] and self.standby_input == "wake":
                    woken = self.change(("ZM" if match[1] == "SI" else match[1]) + "ON")
                zone["input"] = code
                if match[1] != "SI":
                    self.notify(f"Z{match[1][1]} {self.input_name(code)}")
                return [*woken, match[1] + code]
        return None

    # Guesses about Quick Select:
    #   - It does nothing while its zone is off.
    #   - It remembers the input, the volume and in the main zone the sound mode. The documents do not say what it is.
    #   - 1 to 4 start with the factory settings of the AVR-X1400H, in every zone and model that has those inputs.
    #     Number 5 is empty, and an empty one changes nothing.
    #   - Another input ends the active one.
    #   - Marantz calls it Smart Select (MSSMART1). That is from the project denonavr. MSSMART0, "MSSMART ?" and the
    #     commands for zones (Z2SMART1) are guesses.
    def quick_name(self, number):
        return ("MS" if number == 1 else f"Z{number}") + ("SMART" if self.model["brand"] == "Marantz" else "QUICK")

    def quick_command(self, command):
        """The parts of a Quick Select command: name, zone, button and MEMORY. None if this model does not have it."""
        match = re.fullmatch(r"((?:MS|Z([23]))(?:QUICK|SMART))(?:([1-5])( MEMORY)?| \?)", command)
        number = int(match[2] or 1) if match else 0
        count = self.model["quick"][number > 1]
        if number not in self.zones or not count or int(match[3] or 1) > count or match[1] != self.quick_name(number):
            return None
        return match[1], number, match[3], bool(match[4])

    def use_quick_select(self, command, number, button, memory):
        zone = self.zones[number]
        label = ("" if number == 1 else f"Z{number} ") + ("Smart" if "SMART" in command else "Quick") + f" Select {button}"
        if not zone["power"]:
            log("state", f"{label} does nothing, zone {number} is off")
            return []
        if memory:
            self.saved[number][button] = {"input": zone["input"], "volume": zone["volume"], "sound": self.sound_mode}
            self.quick[number], self.quick_input[number] = int(button), zone["input"]
            self.notify(f"{label} Memory")
            return [command]
        saved = self.saved[number].get(button)
        lines = [command]
        if saved:
            zone["input"] = saved["input"]
            lines.append(("SI" if number == 1 else f"Z{number}") + saved["input"])
            if self.has_volume(number):
                lines += self.change(("MV" if number == 1 else f"Z{number}") + self.digits(saved["volume"]))
            if number == 1 and "sound" in saved and saved["sound"] != self.sound_mode:
                self.sound_mode = saved["sound"]
                lines.append("MS" + self.sound_mode)
        self.quick[number], self.quick_input[number] = int(button), zone["input"]
        self.notify(label)
        return lines

    def end_quick_selects(self):
        """MSQUICK0 for a zone that has another input now. The document only says that something can end one, not what."""
        ended = [number for number, zone in self.zones.items() if self.quick[number] and zone["input"] != self.quick_input[number]]
        for number in ended:
            self.quick[number] = 0
        return [] if self.model["name"] == "AVR-1713" else [self.quick_name(number) + "0" for number in ended]

    def key_name(self, command):
        """The name of a key of the remote, or None if this model does not have it."""
        level = self.model["keys"]
        if command in ("MNINF", "MNOPT"):
            return MENU_KEYS[command] if level >= 2 else None
        if command in ("NS9F", "NS9G"):
            return PLAYER_KEYS[command] if level >= 3 and self.model["player"] else None
        if command in MENU_KEYS and level:
            return MENU_KEYS[command]
        if not self.model["player"]:
            return None
        return PLAYER_KEYS.get(command, command) if level and re.fullmatch(r"NS9[0-4A-KMWXYZ]", command) else None

    def set_play_state(self, state):
        if state == "play" and self.zones[1]["input"] != "NET":
            self.execute("SINET")
            self.log_state()
        if state != self.play_state:
            self.play_state = state
            log("state", f"HEOS: {state}")
        self.on_heos("player_state_changed", f"pid=1&state={state}")

    def status_xml(self, number):
        zone = self.zones.get(number)
        values = {"Power": "", "InputFuncSelect": "", "VolumeDisplay": "Relative" if self.decibels else "Absolute",
                  "MasterVolume": "  0", "Mute": ""}
        if zone:
            decibels = zone["volume"] - 80
            values.update({
                "Power": "ON" if zone["power"] else "OFF",
                "InputFuncSelect": zone["input"],
                "MasterVolume": "--" if zone["volume"] == self.no_sound or not self.has_volume(number)
                                else f"{decibels:.1f}" if number == 1 else f"{decibels:.0f}",
                "Mute": "on" if zone["mute"] else "off",
            })
        items = "".join(f"<{name}><value>{value}</value></{name}>\n" for name, value in values.items())
        return f'<?xml version="1.0" encoding="utf-8" ?>\n<item>\n{items}</item>\n'


class FakeDenon:
    """The network side: everything the receiver listens to."""

    def __init__(self, model, no_status):
        self.no_status = no_status
        self.servers = []
        self.writers = set()        # every open connection
        self.telnet = set()
        self.heos = {}              # connection -> wants events
        self.ssdp = None
        self.plugged = False
        self.problems = []
        self.shown_minutes = []     # of the sleep timers
        self.use_model(model)

    def use_model(self, model):
        self.model = model
        self.receiver = Receiver(model)
        self.receiver.on_lines = self.send_telnet
        self.receiver.on_heos = self.send_heos_event

    # ---- Start and stop ----

    async def plug(self):
        self.plugged = True
        self.problems = []
        services = [] if self.model["speaker"] else [(23, "Telnet", self.serve_telnet)]
        for port, style in WEB[self.model["web"]].items():
            if self.no_status and style in ("lite", "full"):
                style = "forbidden"
            services.append((port, f"HTTP ({style})", self.web_handler(style)))
        if self.model["heos"]:
            services.append((1255, "HEOS", self.serve_heos))
        for port, name, handler in services:
            try:
                # All addresses: macOS then allows ports below 1024 without sudo
                self.servers.append(await asyncio.start_server(self.tracked(handler), listen_address or "0.0.0.0", port))
                log("start", f"{name} on port {port}")
            except PermissionError:
                self.problem(f"{name}: port {port} needs more rights, start this script with sudo")
            except OSError as error:
                self.problem(f"{name}: can't use port {port}, is another program using it? (error {error.errno})")
        if self.model["web"] in DESCRIPTION:
            await self.start_ssdp()
        changed()

    def problem(self, text):
        self.problems.append(text)
        log("ERROR", text, "error")

    async def switch_model(self, key):
        await self.unplug()
        self.use_model(MODELS[key])
        log("model", f"now {self.model['name']}" + ("" if self.model["speaker"] else ", in standby"))
        await self.plug()

    def reachable(self):
        return self.receiver.network_standby or self.receiver.system_on()

    async def unplug(self):
        self.plugged = False
        for server in self.servers:
            server.close()
        self.servers = []
        for writer in list(self.writers):
            writer.transport.abort()
        if self.ssdp:
            self.ssdp.close()
            self.ssdp = None
        changed()

    def tracked(self, handler):
        async def run(reader, writer):
            if not self.reachable():        # nothing answers in standby with this setting
                writer.transport.abort()
                return
            self.writers.add(writer)
            try:
                await handler(reader, writer)
            except (OSError, ValueError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
                pass        # the other side is gone, or sent rubbish
            finally:
                self.writers.discard(writer)
                self.telnet.discard(writer)
                self.heos.pop(writer, None)
                writer.close()
                changed()
        return run

    def run_command(self, command, source):
        """One command of the AVR control protocol."""
        receiver = self.receiver
        if command.endswith("?"):
            answer = receiver.execute(command)
            log(source, command if answer else f"{command}   <- not known by this model, ignored", "question" if answer else "error")
            return answer or []
        answer = receiver.execute(command)
        if answer is None:
            log(source, f"{command}   <- not known by this model, ignored", "error")
        else:
            log(source, command)
            receiver.log_state()
        self.check_network()
        return answer or []

    async def watch_sleep_timers(self):
        while True:
            for command in self.receiver.ended_timers():
                self.run_command(command, "sleep")
            shown = [self.receiver.sleep_minutes(number) for number in self.receiver.zones]
            if shown != self.shown_minutes:
                self.shown_minutes = shown
                changed()
            await asyncio.sleep(0.5)

    def check_network(self):
        if not self.reachable() and self.writers:
            log("state", "the network is off in standby")
            for writer in list(self.writers):
                writer.transport.abort()

    # ---- Telnet, port 23 ----

    async def serve_telnet(self, reader, writer):
        self.telnet.add(writer)
        peer = writer.get_extra_info("peername")[0]
        log("telnet", f"{peer} connected")
        buffer = ""
        while True:
            data = await reader.read(1024)
            if not data:
                break
            *commands, buffer = re.split(r"[\r\n]+", buffer + data.decode("ascii", "ignore"))
            buffer = buffer[-200:]
            for command in filter(None, commands):
                answer = self.run_command(command, "telnet")
                if command.endswith("?"):       # changes already went to everybody
                    writer.write("".join(line + "\r" for line in answer).encode())
        log("telnet", f"{peer} disconnected")

    def send_telnet(self, lines):
        for writer in self.telnet:
            writer.write("".join(line + "\r" for line in lines).encode())

    # ---- HTTP ----

    def web_handler(self, style):
        async def serve(reader, writer):
            head = (await reader.readuntil(b"\r\n\r\n")).decode("latin-1")
            target = head.split(" ")[1]
            length = re.search(r"^content-length:\s*(\d+)", head, re.I | re.M)
            question = await reader.readexactly(int(length[1])) if length and int(length[1]) < 100000 else b""
            status, body = self.web_page(style, target, question.decode("utf-8", "ignore"))
            port = writer.get_extra_info("sockname")[1]
            if status == 404 and "/upnp/" not in target:
                log("http", f"port {port}: {target}   <- does not exist", "error")
            elif "Direct.xml" not in target:
                log("http", f"port {port}: {target}" + (" (refused)" if status == 403 else ""), "question")
            reason = {200: "OK", 403: "Forbidden", 404: "Not Found"}[status]
            data = body.encode()
            writer.write(f"HTTP/1.1 {status} {reason}\r\nContent-Type: text/xml\r\n"
                         f"Content-Length: {len(data)}\r\nConnection: close\r\n\r\n".encode() + data)
            await writer.drain()
        return serve

    def web_page(self, style, target, question=""):
        path, _, query = target.partition("?")
        query = unquote(query)
        form = path.replace("/goform/", "")
        receiver = self.receiver

        if style == "forbidden":
            return 403, "Error 403: Forbidden\n"
        if style == "undefined":
            return 200, ("<html><head><title>Document Error: Data follows</title></head>\n<body>"
                         f"<h2>Access Error: Data follows</h2>\n<p>Form {re.sub('[<>&]', '', form)} is not defined</p></body></html>\n")
        if style == "description":
            if path == DESCRIPTION[self.model["web"]][1]:
                return 200, self.description_xml()
            return 404, "Not found"

        if form == "Deviceinfo.xml" and self.model["year"] >= 2012:
            return 200, self.device_info_xml()
        if form == "AppCommand.xml" and style == "lite":
            return 200, self.levels_xml() if "GetChLevel" in question else self.app_command_xml()
        if form == ("formMainZone_MainZoneXmlStatus.xml" if self.model["year"] >= 2012 else "formMainZone_MainZoneXml.xml") and style == "full":
            return 200, receiver.status_xml(1).replace("</item>", self.input_lists_xml() + "</item>")

        match = re.fullmatch(r"form(?:MainZone_MainZone|Zone([23])_Zone\1)XmlStatus(Lite)?\.xml", form)
        if match:
            if style == "lite" and not match[2]:
                return 403, "Error 403: Forbidden\n"
            return 200, receiver.status_xml(int(match[1] or 1))
        if form == "formiPhoneAppDirect.xml":
            self.run_command(query.replace("+", " "), "http")
            return 200, ""

        match = re.fullmatch(r"([123])\+(PowerOn|PowerStandby|MuteOn|MuteOff|-?\d+\.\d)", query)
        kind = {"formiPhoneAppPower.xml": "Power", "formiPhoneAppMute.xml": "Mute",
                "formiPhoneAppVolume.xml": "Volume"}.get(form)
        if match and kind and int(match[1]) in receiver.zones:
            zone, value = match[1], match[2]
            prefix = "" if zone == "1" else "Z" + zone
            command = None
            if kind == "Volume" and value[-1].isdigit():
                level = float(value) + 80
                if 0 <= level <= 98:
                    command = (prefix or "MV") + receiver.digits(level)
            elif value.startswith(kind):
                on = value.endswith("On")
                command = (prefix or "ZM") + ("ON" if on else "OFF") if kind == "Power" else f"{prefix}MU{'ON' if on else 'OFF'}"
            if command:
                self.run_command(command, "http")
                return 200, receiver.status_xml(int(zone))
        return 404, "Not found"

    def sources(self):
        """Every input as the receiver itself calls it, and with the name that the owner gave it."""
        old = self.model["year"] < 2012
        return [(code, code if old else SOURCE_NAMES.get(code, code), self.receiver.input_name(code))
                for code in self.model["inputs"] if not (self.model["heos"] and code in ("USB", "IRADIO"))]

    def device_info_xml(self):
        zones = ""
        for number in range(self.model["zones"]):
            sources = [("SOURCE", "SOURCE", "SOURCE")] * (number > 0) + self.sources()
            zones += (f"<DeviceZoneCapabilities>\n<Zone>\n<No>{number}</No>\n</Zone>\n<InputSource>\n<Control>1</Control>\n<List>\n"
                      + "".join(f"<Source>\n<FuncName>{name}</FuncName>\n<DefaultName>{NAMES.get(code, name)}</DefaultName>\n</Source>\n"
                                for code, name, _ in sources)
                      + "</List>\n</InputSource>\n</DeviceZoneCapabilities>\n")
        star = "" if self.model["heos"] else "*"
        return (f'<?xml version="1.0" encoding="utf-8" ?>\n<Device_Info>\n<ModelName>{star}{self.model["name"]}</ModelName>\n'
                f"<DeviceZones>{self.model['zones']}</DeviceZones>\n{zones}</Device_Info>\n")

    def levels_xml(self):
        """The answer to GetChLevel, in half steps: 0 is -12 dB and 24 is 0 dB."""
        level = self.receiver.subwoofer_level()
        channels = "".join(f"<ch>\n<name>{name}</name>\n<status>1</status>\n<sptype>1</sptype>\n<level>{value:.1f}dB</level>\n"
                           f"<value>{int((value + 12) * 2)}</value>\n</ch>\n" for name, value in (("SW", level), ("FL", 0), ("FR", 0)))
        return ('<?xml version="1.0" encoding="utf-8" ?>\n<rx>\n<cmd>\n'
                f"<status>{int(self.receiver.zones[1]['power'] and self.receiver.signal)}</status>\n<chlists>\n{channels}</chlists>\n</cmd>\n</rx>\n")

    def app_command_xml(self):
        """Always answers GetRenameSource and GetDeletedSource, other commands but GetChLevel are not simulated."""
        renames = "".join(f"<list><name>{name}</name><rename>{new:<16}</rename></list>\n" for _, name, new in self.sources())
        deletes = "".join(f"<list><name>{name}</name><FuncName>{name}</FuncName><use>{int(code not in HIDDEN)}</use></list>\n"
                          for code, name, _ in self.sources())
        return ('<?xml version="1.0" encoding="utf-8" ?>\n<rx>\n'
                f"<cmd>\n<functionrename>\n{renames}</functionrename>\n</cmd>\n"
                f"<cmd>\n<functiondelete>\n{deletes}</functiondelete>\n</cmd>\n</rx>\n")

    def input_lists_xml(self):
        sources = self.sources()
        names = "".join(f"<value>{name}</value>" for _, name, _ in sources)
        renames = "".join(f"<value><value>{new:<12}</value></value>" for _, _, new in sources)
        deletes = "".join(f"<value>{'DEL' if code in HIDDEN else 'USE'}</value>" for code, _, _ in sources)
        return f"<InputFuncList>{names}</InputFuncList><RenameSource>{renames}</RenameSource><SourceDelete>{deletes}</SourceDelete>"

    def description_xml(self):
        brand = self.model["brand"]
        name = f"{brand} {self.model['name']}"
        return f"""<?xml version="1.0" encoding="utf-8"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
<specVersion><major>1</major><minor>0</minor></specVersion>
<device>
<deviceType>urn:schemas-denon-com:device:AiosDevice:1</deviceType>
<friendlyName>Fake {name}</friendlyName>
<manufacturer>{brand}</manufacturer>
<modelName>{name}</modelName>
<serialNumber>{SERIAL}</serialNumber>
<UDN>{device_uuid()}</UDN>
<deviceList>
<device>
<deviceType>urn:schemas-denon-com:device:ACT-Denon:1</deviceType>
<friendlyName>ACT-{name}</friendlyName>
<manufacturer>{brand}</manufacturer>
<modelName>{name}</modelName>
<serialNumber>{SERIAL}</serialNumber>
<firmware_version>1.0.0</firmware_version>
</device>
</deviceList>
</device>
</root>
"""

    # ---- HEOS, port 1255 ----

    async def serve_heos(self, reader, writer):
        self.heos[writer] = False
        peer = writer.get_extra_info("peername")[0]
        log("heos", f"{peer} connected")
        while True:
            data = await reader.readline()
            if not data:
                break
            line = data.decode("utf-8", "replace").strip()
            if line:
                self.heos_command(writer, line)
        log("heos", f"{peer} disconnected")

    @staticmethod
    def write_heos(writer, heos, payload=None):
        message = {"heos": heos} if payload is None else {"heos": heos, "payload": payload}
        writer.write((json.dumps(message) + "\r\n").encode())

    def send_heos_event(self, name, message):
        for writer, enabled in self.heos.items():
            if enabled:
                self.write_heos(writer, {"command": "event/" + name, "message": message})

    def heos_command(self, writer, line):
        match = re.fullmatch(r"heos://([a-z_]+/[a-z_]+)(?:\?(.*))?", line)
        command, query = (match[1], match[2] or "") if match else (line, "")
        args = dict(pair.partition("=")[::2] for pair in query.split("&") if pair)

        def success(message=query, payload=None):
            self.write_heos(writer, {"command": command, "result": "success", "message": message}, payload)

        def fail(code, text):
            log("heos", f"{line}   <- {text}", "error")
            self.write_heos(writer, {"command": command, "result": "fail", "message": f"eid={code}&text={text}&{query}"})

        log("heos", line, "info" if re.search(r"/(set|play)_", command) else "question")

        if command == "system/register_for_change_events" and args.get("enable") in ("on", "off"):
            self.heos[writer] = args["enable"] == "on"
            return success()
        if command == "system/heart_beat":
            return success("")
        if command == "player/get_players":
            player = {
                "name": "Fake " + self.model["name"], "pid": 1, "model": f"{self.model['brand']} {self.model['name']}", "version": "1.0.0",
                "network": "wired", "lineout": 1, "serial": SERIAL,
            }
            # Without the address if that is 127.0.0.1: a Docker container also arrives there, but used another address
            address = writer.get_extra_info("sockname")[0]
            return success("", [player if address.startswith("127.") and not listen_address else {**player, "ip": address}])
        if command.startswith(("player/", "browse/")) and command != "browse/browse" and args.get("pid") != "1":
            return fail(2, "ID not valid") if "pid" in args else fail(3, "Command arguments not correct.")
        if command == "player/get_play_state":
            return success(f"pid=1&state={self.receiver.play_state}")
        if command == "player/set_play_state":
            if args.get("state") not in ("play", "pause", "stop"):
                return fail(9, "Out of range")
            success()
            return self.receiver.set_play_state(args["state"])
        if command == "player/get_volume":
            return success(f"pid=1&level={self.receiver.heos_level()}")
        if command == "player/get_mute":
            return success(f"pid=1&state={'on' if self.receiver.zones[1]['mute'] else 'off'}")
        if command == "player/set_volume":
            if not re.fullmatch(r"\d{1,3}", args.get("level", "")) or int(args["level"]) > 100:
                return fail(9, "Out of range")
            success()
            return self.receiver.set_heos_sound(volume=int(args["level"]))
        if command == "player/set_mute":
            if args.get("state") not in ("on", "off"):
                return fail(9, "Out of range")
            success()
            return self.receiver.set_heos_sound(mute=args["state"] == "on")
        if command in ("player/play_next", "player/play_previous"):
            return success()
        if command == "browse/browse" and args.get("sid") == "1028":
            return success(f"sid=1028&returned={len(FAVORITES)}&count={len(FAVORITES)}", [
                {"container": "no", "mid": f"favorite{index}", "type": "station", "playable": "yes", "name": name, "image_url": ""}
                for index, name in enumerate(FAVORITES)])
        if command == "browse/play_preset":
            if args.get("preset") not in ("1", "2", "3"):
                return fail(9, "Out of range")      # it has three favorites
            success()
            self.receiver.set_play_state("play")
            return self.send_heos_event("player_now_playing_changed", "pid=1")
        return fail(1, "Command not recognized.")

    # ---- Discovery (SSDP), UDP port 1900 ----

    async def start_ssdp(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            # Other programs on this computer can use this port at the same time
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            if hasattr(socket, "SO_REUSEPORT"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            sock.bind(("", 1900))
            joined = 0
            for address in {own_address(), listen_address or "127.0.0.1"}:
                try:
                    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                                    struct.pack("4s4s", socket.inet_aton("239.255.255.250"), socket.inet_aton(address)))
                    joined += 1
                except OSError:
                    pass
            if not joined:
                raise OSError("no network")
            sock.setblocking(False)
            self.ssdp, _ = await asyncio.get_running_loop().create_datagram_endpoint(lambda: Discovery(self), sock=sock)
            log("start", "Discovery on UDP port 1900")
        except OSError as error:
            sock.close()
            self.problem(f"Discovery does not work, everything else does ({error})")


class Discovery(asyncio.DatagramProtocol):
    def __init__(self, denon):
        self.denon = denon
        self.transport = None

    def connection_made(self, transport):
        self.transport = transport

    def datagram_received(self, data, address):
        text = data.decode("latin-1")
        wanted = re.search(r"^st:\s*(\S+)", text, re.I | re.M)
        types = ["upnp:rootdevice", "urn:schemas-denon-com:device:ACT-Denon:1", "urn:schemas-denon-com:device:AiosDevice:1",
                 "urn:schemas-upnp-org:device:MediaRenderer:1"]
        if not text.startswith("M-SEARCH") or not wanted or not self.denon.reachable():
            return
        port, path = DESCRIPTION[self.denon.model["web"]]
        for kind in types:
            if wanted[1] in ("ssdp:all", kind):
                answer = ("HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=180\r\nEXT:\r\n"
                          f"LOCATION: http://{own_address(address[0])}:{port}{path}\r\n"
                          f"SERVER: LINUX UPnP/1.0 {self.denon.model['brand']}-Heos/149200\r\n"
                          f"ST: {kind}\r\nUSN: {device_uuid()}::{kind}\r\n\r\n")
                self.transport.sendto(answer.encode(), address)
        log("search", f"from {address[0]} for {wanted[1]}", "question")


listen_address = ""     # only this address of the computer, so several receivers can run on one computer


def own_address(towards="192.0.2.1"):
    """The address of this computer on the network that leads to the other address. Sends nothing."""
    if listen_address:
        return listen_address
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        try:
            sock.connect((towards, 9))
            return sock.getsockname()[0]
        except OSError:
            return "127.0.0.1"


def own_name():
    """The hostname of this computer for other devices in the network, or "" if it has none."""
    name = socket.gethostname()
    if sys.platform == "darwin":
        # The name that macOS announces itself. The other one can come from the router.
        try:
            local = subprocess.run(["/usr/sbin/scutil", "--get", "LocalHostName"], capture_output=True, text=True, timeout=5)
            name = local.stdout.strip() or name
        except (OSError, subprocess.SubprocessError):
            pass
    if name.partition(".")[0] in ("", "localhost"):
        return ""
    return name if "." in name else name + ".local"


# Docker Desktop has its own name for the computer it runs on. Names with .local often fail in a container.
DOCKER_NAME = "host.docker.internal" if sys.platform in ("darwin", "win32") else ""


async def remote(denon, line):
    """What you type. Returns False to stop."""
    words = line.split()
    if not words:
        return True
    receiver = denon.receiver
    zone = ""
    if len(words) > 1 and re.fullmatch(r"z[123]", words[0].lower()):
        zone = words.pop(0).upper()
        zone = "" if zone == "Z1" else zone
    word = words[0].lower()
    value = words[1].upper() if len(words) > 1 else ""

    if word in ("quit", "exit"):
        return False
    if word == "help":
        print(HELP, flush=True)
    elif word == "status":
        print("\n".join("  " + row for row in receiver.describe()), flush=True)
    elif word == "unplug":
        await denon.unplug()
        log("remote", "unplugged, nothing answers now. Type 'plug' to restore it.")
    elif word == "plug":
        if denon.plugged:
            log("remote", "already plugged in")
        else:
            await denon.plug()
    elif word in ("play", "pause", "stop") and receiver.model["heos"]:
        receiver.set_play_state(word)
    elif word == "model" and value.lower() in MODELS:
        await denon.switch_model(value.lower())
    elif word == "quick" and value:
        denon.run_command(receiver.quick_name(int(zone[1:] or 1)) + value, "remote")
    elif word == "vol" and re.fullmatch(r"\d{1,2}(\.[05])?", value):
        denon.run_command((zone or "MV") + receiver.digits(float(value)), "remote")
    elif word == "input" and value:
        denon.run_command((zone or "SI") + value, "remote")
    else:
        command = {
            "on": (zone or "ZM") + "ON", "off": (zone or "ZM") + "OFF",
            "up": (zone or "MV") + "UP", "down": (zone or "MV") + "DOWN",
            "mute": zone + "MUON", "unmute": zone + "MUOFF",
        }.get(word, line.strip().upper())
        for answer in denon.run_command(command, "remote"):
            if command.endswith("?"):
                print("  " + answer, flush=True)
    return True


def read_keyboard(loop, lines):
    """In its own thread, as reading the keyboard waits. Without a keyboard it just ends."""
    try:
        for line in sys.stdin:
            loop.call_soon_threadsafe(lines.put_nowait, line)
    except (OSError, ValueError, RuntimeError):
        pass


# ---- The front panel, a page in your browser ----

class Panel:
    def __init__(self, denon):
        self.denon = denon
        self.queues = set()
        self.hostname = own_name()
        self.page = PAGE.replace("/*MODELS*/", json.dumps(
            [{"key": key, "name": entry["name"], "brand": entry["brand"], "year": entry["year"]}
             for key, entry in reversed(MODELS.items())]))
        watchers.add(self.changed)

    def changed(self):
        for queue in self.queues:
            queue.set()

    def state(self, after):
        denon, receiver = self.denon, self.denon.receiver
        entry = denon.model
        return {
            "model": entry["name"].lower().replace(" ", "-"), "speaker": entry["speaker"], "name": entry["name"], "brand": entry["brand"], "heos": entry["heos"],
            "address": own_address(), "hostname": self.hostname, "dockerName": DOCKER_NAME, "plugged": denon.plugged, "reachable": denon.plugged and denon.reachable(),
            "problems": denon.problems, "telnet": len(denon.telnet), "heosConnections": len(denon.heos),
            "keys": entry["keys"], "led": entry["led"], "noSound": entry["no_sound"],
            # Quick Select
            "quick": entry["quick"],
            # Sound modes
            "chosenMode": receiver.chosen_mode, "soundModes": sound_modes(entry),
            # Sleep timer
            "sleepZones": entry["sleep_zones"], "sleep": {number: receiver.sleep_minutes(number) for number in receiver.zones},
            # Dynamic Volume
            "dynamicVolume": receiver.dynamic_volume.get(receiver.zones[1]["input"], "OFF"), "dynamicVolumes": receiver.dynamic_volumes,
            # All Zone Stereo
            "hasAllZone": entry["all_zone"], "allZone": receiver.all_zone, "allZoneStart": receiver.all_zone_start,
            "zones": [{**zone, "number": number, "name": receiver.input_name(zone["input"]),
                       "hasVolume": receiver.has_volume(number)} for number, zone in receiver.zones.items()],
            "subwoofer": receiver.subwoofer_level(), "signal": receiver.signal,
            "inputs": [{"code": code, "name": receiver.input_name(code)} for code in entry["inputs"]],
            "play": receiver.play_state, "playerName": "Fake " + entry["name"], "soundMode": receiver.sound_mode, "preset": receiver.preset,
            "limit": receiver.limit, "networkStandby": receiver.network_standby, "decibels": receiver.decibels,
            "standbyInput": receiver.standby_input,
            "notice": receiver.notice, "log": [line for line in history if line["id"] > after],
        }

    async def serve(self, reader, writer):
        try:
            head = (await reader.readuntil(b"\r\n\r\n")).decode("latin-1")
            method, target = head.split(" ")[:2]
            length = re.search(r"^content-length:\s*(\d+)", head, re.I | re.M)
            body = await reader.readexactly(min(int(length[1]), 10000)) if length else b""
            if target == "/events":
                await self.events(writer)
            elif target == "/do" and method == "POST":
                # Other web pages can't send this header, so they can't press buttons here
                if "x-panel:" in head.lower():
                    await self.press(json.loads(body))
                self.answer(writer, "application/json", "{}")
            elif target == "/":
                self.answer(writer, "text/html; charset=utf-8", self.page)
            else:
                self.answer(writer, "text/plain", "Not found", "404 Not Found")
            await writer.drain()
        except (OSError, ValueError, KeyError, TypeError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
            pass
        finally:
            writer.close()

    @staticmethod
    def answer(writer, kind, body, status="200 OK"):
        data = body.encode()
        writer.write(f"HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {len(data)}\r\n"
                     "Cache-Control: no-store\r\nConnection: close\r\n\r\n".encode() + data)

    async def events(self, writer):
        writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\n\r\n")
        change = asyncio.Event()
        self.queues.add(change)
        last = 0
        try:
            while not writer.is_closing():
                change.clear()
                state = self.state(last)
                if state["log"]:
                    last = state["log"][-1]["id"]
                writer.write(f"data: {json.dumps(state)}\n\n".encode())
                await writer.drain()
                try:
                    await asyncio.wait_for(change.wait(), 15)
                    await asyncio.sleep(0.02)       # several changes in one message
                except asyncio.TimeoutError:
                    pass
        finally:
            self.queues.discard(change)

    async def press(self, request):
        """A button or knob. Knobs send how many clicks they turned."""
        denon, receiver = self.denon, self.denon.receiver
        action, value = request["action"], request.get("value")
        main = receiver.zones[1]
        number = int(request.get("zone", 1))
        zone = receiver.zones.get(number)

        # These also work without network or power
        if action == "plug":
            if value and not denon.plugged:
                await denon.plug()
            elif not value and denon.plugged:
                await denon.unplug()
                log("panel", "network cable out")
        elif action == "model" and value in MODELS:
            await denon.switch_model(value)
        elif action == "limit":
            receiver.limit = value if value in (60, 70, 80) else None
            if receiver.limit and main["volume"] != receiver.no_sound and main["volume"] > receiver.limit:
                self.command(f"MV{receiver.limit}")
        elif action == "signal":
            receiver.signal = bool(value)
        elif action == "networkStandby":
            receiver.network_standby = bool(value)
            denon.check_network()
        elif action == "standbyInput" and value in STANDBY_INPUT:
            receiver.standby_input = value
        elif action == "decibels":
            receiver.decibels = bool(value)
        # Quick Select
        # Sound modes
        elif action == "soundMode":
            self.command("MS" + str(value))
        # Sleep timer
        elif action == "sleep":
            self.command(("" if number == 1 else f"Z{number}") + (f"SLP{int(value):03d}" if value else "SLPOFF"))
        elif action == "later":
            receiver.sleep = {timed: end - int(value) * 60 for timed, end in receiver.sleep.items()}
        # Dynamic Volume
        elif action == "dynamicVolume":
            if main["power"]:
                self.command(f"PSDYNVOL {value}")
        # All Zone Stereo
        elif action == "allZoneStart" and value in receiver.ALL_ZONE_START:
            receiver.all_zone_start = value
        elif action == "allZone" and receiver.model["all_zone"]:
            self.command("MNZST OFF" if receiver.all_zone else "MNZST ON")
        elif action == "raw":
            self.command(str(value).strip().upper()[:50])
        elif not zone:
            return
        elif denon.model["speaker"] and action in ("volume", "mute"):
            log("panel", action)
            if action == "mute":
                receiver.set_heos_sound(mute=not zone["mute"])
            else:
                receiver.set_heos_sound(volume=zone["volume"] + int(value))
        elif denon.model["speaker"] and action != "heos":
            return      # it has no other keys
        elif action == "power":
            prefix = "ZM" if number == 1 else f"Z{number}"
            on = not zone["power"]
            self.command("PWON" if on and number == 1 and not receiver.system_on() else prefix + ("ON" if on else "OFF"))
        elif not zone["power"]:
            return      # the other keys do nothing in standby
        elif action == "volume" and receiver.has_volume(number):
            volume = zone["volume"]
            for _ in range(min(abs(int(value)), 200)):
                volume = receiver.step(volume, value > 0, 0.5 if number == 1 else 1)
            self.command(("MV" if number == 1 else f"Z{number}") + receiver.digits(volume))
        elif action == "subwoofer":
            level = min(12.0, max(-12.0, receiver.subwoofer_level() + int(value) / 2))
            self.command("CVSW " + receiver.digits(level + 50))
        elif action == "source":
            codes = [code for code in receiver.model["inputs"] if code not in SUB_INPUTS]
            if number > 1:
                codes.append("SOURCE")
            position = codes.index(zone["input"]) if zone["input"] in codes else 0
            self.command(("SI" if number == 1 else f"Z{number}") + codes[(position + int(value)) % len(codes)])
        elif action == "input":
            self.command(("SI" if number == 1 else f"Z{number}") + str(value))
        elif action == "mute":
            self.command(("" if number == 1 else f"Z{number}") + ("MUOFF" if zone["mute"] else "MUON"))
        elif action == "quick":
            self.command(receiver.quick_name(number) + str(int(value)))
        elif action == "key":
            self.command(str(value))
        elif action == "preset":
            if main["input"] == "TUNER":
                receiver.preset = (receiver.preset - 1 + int(value)) % 56 + 1
                receiver.notify(f"Preset {receiver.preset:02d}")
                denon.send_telnet([f"TPAN{receiver.preset:02d}"])
                log("panel", f"tuner preset {receiver.preset}")
        elif action == "heos" and receiver.model["heos"] and value in ("play", "pause", "stop"):
            log("panel", f"HEOS {value}")
            receiver.set_play_state(value)
        changed()

    def command(self, command):
        self.denon.run_command(command, "panel")


async def main():
    global SERIAL, listen_address
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model", type=str.lower, choices=MODELS, default="avr-x1400h", metavar="NAME",
                        help="for example avr-x3900h, see --list (default: avr-x1400h)")
    parser.add_argument("--list", action="store_true", help="show all models and stop")
    parser.add_argument("--list-json", action="store_true", help="show what every model has, for other programs, and stop")
    parser.add_argument("--telnet-only", action="store_true",
                        help="refuse the web pages, like some newer models do, so only Telnet and HEOS are left")
    parser.add_argument("--standby-input", choices=STANDBY_INPUT, default=Receiver.standby_input,
                        help="what choosing an input does in standby: only change the input (default), also switch on, or nothing")
    parser.add_argument("--panel-port", type=int, default=8090, help="port of the front panel (default: 8090)")
    parser.add_argument("--panel-host", default="127.0.0.1",
                        help="use 0.0.0.0 to open the front panel from another device in your network")
    parser.add_argument("--address", default="", help="listen on this address of the computer only, to run several receivers at once")
    parser.add_argument("--serial", default=SERIAL, help=f"serial number, different for every receiver (default: {SERIAL})")
    parser.add_argument("--no-browser", action="store_true", help="do not open the front panel by itself")
    parser.add_argument("--verbose", action="store_true", help="also show every question about the state here")
    options = parser.parse_args()

    if options.list_json:
        print(json.dumps({key: {**entry, "names": {code: Receiver(entry).input_name(code) for code in entry["inputs"]}}
                          for key, entry in MODELS.items()}))
        return
    if options.list:
        control = {"lite": "HTTP 8080, Telnet, HEOS", "full": "HTTP 80, Telnet",
                   "undefined": "Telnet (web server without status page)", "none": "Telnet", "speaker": "HEOS only, a speaker without a receiver"}
        for entry in reversed(MODELS.values()):
            print(f"{entry['name']:<12} {entry['year']}  {entry['zones']} zone{'s' if entry['zones'] > 1 else ' '}  {control[entry['web']]}")
        return

    log.verbose = options.verbose
    SERIAL, listen_address = options.serial, options.address
    Receiver.standby_input = options.standby_input
    denon = FakeDenon(MODELS[options.model], options.telnet_only)
    await denon.plug()
    print(f"\nFake {denon.model['brand']} {denon.model['name']} on {own_address()}" + ("." if denon.model["speaker"] else ", in standby."))
    panel = Panel(denon)
    if panel.hostname:
        print(f"Hostname: {panel.hostname}")
    if DOCKER_NAME:
        print(f"From Docker on this computer: {DOCKER_NAME}")
    address = f"http://{'127.0.0.1' if options.panel_host == '0.0.0.0' else options.panel_host}:{options.panel_port}"
    try:
        panel_server = await asyncio.start_server(panel.serve, options.panel_host, options.panel_port)
        print(f"Front panel: {address}")
        if not options.no_browser:
            webbrowser.open(address)
    except OSError as error:
        panel_server = None
        print(f"No front panel: can't use port {options.panel_port} (error {error.errno}). Choose another --panel-port.")
        if not denon.servers:
            sys.exit(1)
    print("Type 'help' for commands, Ctrl+C to stop.\n", flush=True)

    timers = asyncio.create_task(denon.watch_sleep_timers())
    lines = asyncio.Queue()
    threading.Thread(target=read_keyboard, args=(asyncio.get_running_loop(), lines), daemon=True).start()
    while await remote(denon, await lines.get()):
        pass
    timers.cancel()
    if panel_server:
        panel_server.close()
    await denon.unplug()


PAGE = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fake Denon receiver</title>
<link rel="icon" href="data:,">
<style>
:root { color-scheme: dark; --glow: #9fe8ff; --dim: 1; }
* { box-sizing: border-box; }
body { margin: 0; padding: 28px 20px 40px; background: #1a1c1f; color: #d5d8dc; font: 14px/1.45 system-ui, sans-serif; }
main { max-width: 1080px; margin: auto; }
button, select, input { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 2px solid var(--glow); outline-offset: 2px; }

.unit { position: relative; display: grid; grid-template-columns: 19% 1fr 21%; gap: 2%; padding: 26px 28px 30px;
  background: linear-gradient(#34363a, #232528 12%, #1f2124); border: 1px solid #4a4d52; border-radius: 8px;
  box-shadow: 0 18px 40px #0009; }
.foot { height: 16px; display: flex; justify-content: space-between; padding: 0 5%; }
.foot i { width: 14%; background: #101113; border-radius: 0 0 4px 4px; }
.side { display: flex; flex-direction: column; align-items: center; gap: 10px; }
.brand { font-weight: 700; letter-spacing: .12em; font-size: 17px; min-height: 26px; }
.label { font-size: 10px; letter-spacing: .06em; color: #a5a9af; text-align: center; }
.knob { width: 100%; aspect-ratio: 1; border-radius: 50%; border: 0; padding: 0; position: relative; cursor: grab; touch-action: none;
  background: radial-gradient(circle, #3a3d42 0 60%, #17181a 61% 64%, #4b4f55 66%, #26282b 100%); box-shadow: 0 5px 12px #000a; }
.knob:active { cursor: grabbing; }
.knob.small { width: 78%; }
.knob::after { content: ""; position: absolute; left: calc(50% - 2px); top: 7%; width: 4px; height: 15%; border-radius: 2px; background: #e8eaed;
  transform-origin: 50% calc(43% / .15); transform: rotate(var(--turn, 0deg)); }
.led { width: 9px; height: 9px; border-radius: 50%; background: #111; border: 1px solid #000; }
.led.green { background: #3fe06c; box-shadow: 0 0 8px #3fe06c; }
.led.white { background: #f4f7ff; box-shadow: 0 0 8px #f4f7ff; }
.led.red { background: #ff4a3d; box-shadow: 0 0 8px #ff4a3d; }
.power { width: 46px; height: 46px; border-radius: 50%; border: 1px solid #55595f; background: linear-gradient(#45484d, #2a2c30); font-size: 19px; }

.window { background: #08090a; border: 1px solid #000; border-radius: 6px; padding: 16px 18px; }
.screen { opacity: var(--dim); transition: opacity .2s; }
canvas { display: block; width: 100%; height: auto; }
.keys { display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px; margin-top: 12px; }
.keys button { border: 1px solid #000; border-radius: 3px; background: linear-gradient(#45484d, #2b2d31); padding: 7px 2px; font-size: 10px; line-height: 1.2; min-height: 40px; }
.keys button:active, .power:active, .panel button:active { filter: brightness(1.4); }
.sockets { display: flex; justify-content: space-around; margin-top: 18px; }
.socket { text-align: center; font-size: 10px; color: #8d9197; }
.socket i { display: block; margin: 0 auto 5px; background: #060606; border: 2px solid #55595f; }

.panels { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; }
.panel { background: #232529; border: 1px solid #34373c; border-radius: 8px; padding: 14px 16px; min-width: 0; }
h2 { margin: 0 0 10px; font-size: 14px; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
.row > span:first-child { width: 108px; color: #a5a9af; }
.panel button, select, input[type=text] { background: #33363b; border: 1px solid #4a4e54; border-radius: 5px; padding: 5px 10px; }
.panel button[aria-pressed=true] { background: #2c5f73; border-color: #4b94b0; }
.panel button:disabled { opacity: .4; cursor: default; }
select { max-width: 100%; }
#zones select { width: 128px; }
#zones b { min-width: 20px; text-align: center; }
#zones .row { gap: 6px; }
#zones .row > span:first-child { width: 56px; }
.problem { background: #4b2020; border: 1px solid #8a3a3a; border-radius: 6px; padding: 8px 12px; margin: 0 0 14px; }
header { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: baseline; margin-bottom: 14px; }
header b { font-size: 16px; }
header span:empty { display: none; }
#log { height: 260px; overflow: auto; font: 12px/1.5 ui-monospace, Menlo, monospace; background: #15171a; border-radius: 5px; padding: 8px 10px; }
#log div { white-space: pre-wrap; overflow-wrap: anywhere; }
#log .question { color: #7d828a; }
#log.quiet .question { display: none; }
#log .error { color: #ff9184; }
#log .from-state { color: var(--glow); }
.wide { grid-column: 1 / -1; }
.speaker .receiver-only { display: none; }
@media (max-width: 760px) { .panels { grid-template-columns: 1fr; } .unit { grid-template-columns: 1fr 1fr; }
  .middle { grid-column: 1 / -1; order: -1; } .keys { grid-template-columns: repeat(5, 1fr); } .knob { max-width: 150px; } }
</style>
</head>
<body>
<main>
<header><b id="title"></b><span id="hostname"></span><span id="address"></span><span id="docker"></span><span id="connections"></span></header>
<div id="problems"></div>

<div class="unit">
  <div class="side">
    <div class="brand" id="brand"></div>
    <button class="knob small receiver-only" id="source" aria-label="Source select: drag, scroll or use the arrow keys"></button>
    <div class="label receiver-only">SOURCE SELECT</div>
    <div class="led" id="led"></div>
    <button class="power receiver-only" data-action="power" aria-label="Power">&#x23FB;</button>
  </div>
  <div class="middle">
    <div class="window"><div class="screen"><canvas id="display" width="1240" height="220" role="img"></canvas></div></div>
    <div class="keys receiver-only">
      <button data-action="preset" data-value="-1">TUNER PRESET &minus;</button>
      <button data-action="preset" data-value="1">TUNER PRESET +</button>
      <button data-action="power" data-zone="2">ZONE2 ON/OFF</button>
      <button data-action="source" data-value="1" data-zone="2">ZONE2 SOURCE</button>
      <button id="dimmer">DIMMER</button>
      <button id="status">STATUS</button>
      <button data-action="quick" data-value="1">1 CBL/ SAT</button>
      <button data-action="quick" data-value="2">2 Blu-ray</button>
      <button data-action="quick" data-value="3">3 MEDIA PLAYER</button>
      <button data-action="quick" data-value="4" id="quick4">4 HEOS MUSIC</button>
    </div>
    <div class="sockets receiver-only" aria-hidden="true">
      <div class="socket"><i style="width:22px;height:22px;border-radius:50%"></i>PHONES</div>
      <div class="socket" id="auxHdmi"><i style="width:44px;height:14px;margin-top:8px"></i>AUX-HDMI</div>
      <div class="socket"><i style="width:36px;height:14px;margin-top:8px"></i>USB</div>
      <div class="socket"><i style="width:16px;height:16px;margin-top:6px;border-radius:50%"></i>SETUP MIC</div>
    </div>
  </div>
  <div class="side">
    <div class="brand" id="heos"></div>
    <button class="knob" id="volume" aria-label="Master volume: drag, scroll or use the arrow keys"></button>
    <div class="label">MASTER VOLUME</div>
  </div>
</div>
<div class="foot"><i></i><i></i></div>

<div class="panels">
  <section class="panel">
    <h2>Remote control</h2>
    <div class="row"><span class="receiver-only">Input</span><select id="input" class="receiver-only" aria-label="Input"></select><button data-action="mute" id="mute">Mute</button></div>
    <div class="row receiver-only"><span>Menu</span>
      <button data-action="key" data-value="MNCUP" aria-label="Up">&uarr;</button><button data-action="key" data-value="MNCDN" aria-label="Down">&darr;</button>
      <button data-action="key" data-value="MNCLT" aria-label="Left">&larr;</button><button data-action="key" data-value="MNCRT" aria-label="Right">&rarr;</button>
      <button data-action="key" data-value="MNENT">Enter</button><button data-action="key" data-value="MNRTN">Back</button></div>
    <div class="row receiver-only"><span>Subwoofer</span><button data-action="subwoofer" data-value="-1" aria-label="Subwoofer down">&minus;</button><b id="subwoofer"></b>
      <button data-action="subwoofer" data-value="1" aria-label="Subwoofer up">+</button></div>
    <div class="row" id="music"><span>HEOS music</span><button data-action="heos" data-value="play">Play</button>
      <button data-action="heos" data-value="pause">Pause</button><button data-action="heos" data-value="stop">Stop</button></div>
    <!-- Quick Select -->
    <!-- Sound modes -->
    <div class="row receiver-only"><span>Sound mode</span><select id="soundMode" aria-label="Sound mode"></select><span id="soundFormat"></span></div>
    <!-- Sleep timer -->
    <div class="row receiver-only" id="sleepRow"><span>Sleep timer</span><select id="sleep" aria-label="Sleep timer"><option value="0">Off</option></select>
      <button data-action="later" data-value="10">10 minutes later</button><button data-action="later" data-value="1">1 minute later</button><b id="sleepLeft"></b></div>
    <!-- Dynamic Volume -->
    <div class="row" id="dynamicVolumeRow"><span>Dynamic Volume</span><select id="dynamicVolume" aria-label="Dynamic Volume"></select></div>
    <!-- All Zone Stereo -->
    <div class="row" id="allZoneRow"><span>All zones</span><button data-action="allZone" id="allZone">Same music (All Zone Stereo)</button></div>
    <div class="row" id="allZoneStartRow"><span>To test: it</span><select id="allZoneStart" aria-label="What All Zone Stereo does">
      <option value="on">Uses zones that are on</option><option value="all">Also starts the other zones</option>
      <option value="refuse">Does not start (HDMI Audio Out is TV)</option></select></div>
    <div id="zones"></div>
  </section>
  <section class="panel">
    <h2>Situation to test</h2>
    <div class="row"><span>Model</span><select id="model" aria-label="Model"></select></div>
    <div class="row receiver-only"><span>Input in standby</span><select id="standbyInput" aria-label="Choosing an input in standby">
      <option value="keep">Changes, and it stays off</option><option value="wake">Switches it on</option><option value="ignore">Does nothing</option></select></div>
    <div class="row"><span>Network cable</span><button id="plug"></button></div>
    <div class="row receiver-only"><span>In standby</span><select id="networkStandby" aria-label="Network in standby">
      <option value="1">Network stays on (Always On)</option><option value="">Network goes off</option></select></div>
    <div class="row receiver-only"><span>Volume limit</span><select id="limit" aria-label="Volume limit">
      <option value="">Off</option><option>60</option><option>70</option><option>80</option></select></div>
    <div class="row receiver-only"><span>Volume scale</span><select id="decibels" aria-label="Volume scale">
      <option value="">0 - 98</option><option value="1">-79.5 dB - 18.0 dB</option></select></div>
    <div class="row receiver-only"><span>Sound</span><select id="signal" aria-label="Sound">
      <option value="1">Something is playing</option><option value="">Nothing is playing (no subwoofer level)</option></select></div>
  </section>
  <section class="panel wide">
    <h2>What happens</h2>
    <div class="row"><label><input type="checkbox" id="questions"> Show questions about the state</label>
      <form id="raw" class="receiver-only"><input type="text" id="command" placeholder="Denon command, like MV45" aria-label="Denon command"> <button>Send</button></form></div>
    <div id="log" class="quiet"></div>
  </section>
</div>
</main>
<script>
const MODELS = /*MODELS*/;
const $ = id => document.getElementById(id);
const send = (action, value, zone) => fetch('/do', { method: 'POST', headers: { 'X-Panel': '1' }, body: JSON.stringify({ action, value, zone }) }).catch(() => {});
let state, message = '', messageTimer, statusPage = 0, brightness = 0;

/* ---- Display: 16 characters of 5 x 7 dots, like in the manual ---- */
/* One hex pair per column, for the characters from space to ~ */
const FONT = ('0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649552250 0005030000 001C224100 0041221C00 14083E0814 08083E0808 ' +
  '0050300000 0808080808 0060600000 2010080402 3E5149453E 00427F4000 4261514946 2141454B31 1814127F10 2745454539 3C4A494930 0171090503 ' +
  '3649494936 064949291E 0036360000 0056360000 0814224100 1414141414 0041221408 0201510906 324979413E 7E1111117E 7F49494936 3E41414122 ' +
  '7F4141221C 7F49494941 7F09090901 3E4149497A 7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F020C027F 7F0408107F 3E4141413E ' +
  '7F09090906 3E4151215E 7F09192946 4649494931 01017F0101 3F4040403F 1F2040201F 3F4038403F 6314081463 0708700807 6151494543 007F414100 ' +
  '0204081020 0041417F00 0402010204 4040404040 0001020400 2054545478 7F48444438 3844444420 384444487F 3854545418 087E090102 0C5252523E ' +
  '7F08040478 00447D4000 2040443D00 7F10284400 00417F4000 7C04180478 7C08040478 3844444438 7C14141408 081414187C 7C08040408 4854545420 ' +
  '043F444020 3C4040207C 1C2040201C 3C4030403C 4428102844 0C5050503C 4464544C44 0008364100 00007F0000 0041360800 1008081008').split(' ');
const g = $('display').getContext('2d');
const GLOW = getComputedStyle(document.documentElement).getPropertyValue('--glow').trim();
const OFF = '#10191c';

function dots(text) {
  for (let position = 0; position < 16; position++) {
    const columns = FONT[text.charCodeAt(position) - 32] || FONT[0];
    for (let x = 0; x < 5; x++) {
      const bits = parseInt(columns.substr(x * 2, 2), 16);
      for (let y = 0; y < 7; y++) {
        g.fillStyle = bits >> y & 1 ? GLOW : OFF;
        g.fillRect(16 + position * 64 + x * 10, 86 + y * 15, 8.5, 13);
      }
    }
  }
}

const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
function digit(character, x, y, w, h) {
  const t = 5, m = h / 2;
  const boxes = { a: [t, 0, w - 2 * t, t], d: [t, h - t, w - 2 * t, t], g: [t, m - t / 2, w - 2 * t, t], f: [0, t, t, m - t * 1.5],
    b: [w - t, t, t, m - t * 1.5], e: [0, m + t / 2, t, m - t * 1.5], c: [w - t, m + t / 2, t, m - t * 1.5] };
  for (const [name, box] of Object.entries(boxes)) {
    g.fillStyle = SEGMENTS[character].includes(name) ? GLOW : OFF;
    g.fillRect(x + box[0], y + box[1], box[2], box[3]);
  }
}

function lamp(text, x, y, on, size = 17) {
  g.font = `600 ${size}px system-ui, sans-serif`;
  g.fillStyle = on ? GLOW : OFF;
  g.fillText(text, x, y);
}

function infoText() {
  const main = state.zones[0], two = state.zones[1];
  if (message) {
    return message;
  }
  const sound = state.soundMode.toLowerCase().replace(/(^|\s)\w/g, letter => letter.toUpperCase());
  const pages = [main.name, sound, two ? `Zone2 ${two.power ? two.name : 'Off'}` : main.name, state.address];
  return pages[statusPage % pages.length];
}

function draw() {
  g.fillStyle = '#05080a';
  g.fillRect(0, 0, 1240, 220);
  if (!state) {
    return;
  }
  const main = state.zones[0], on = main.power;
  const text = on ? infoText() : '';
  const tuner = on && main.input === 'TUNER';
  dots(text.slice(0, 16).padEnd(16));
  let x = 16;
  for (const [name, lit] of [['AUTO', on], ['HDMI', on && /SAT|DVD|BD|GAME|MPLAY|AUX|HDP|DVR/.test(main.input)], ['DIGITAL', false], ['ANALOG', false],
    ['S.BACK', false], ['DOLBY', on && /DOLBY/.test(state.soundMode)], ['dts', on && /DTS/.test(state.soundMode)], ['AUDYSSEY', false],
    ['TUNED', tuner], ['STEREO', tuner], ['RDS', false], ['SLEEP', on && state.sleep[1] > 0]]) {
    lamp(name, x, 48, lit);
    x += g.measureText(name).width + 14;
  }
  /* The circle turns while HEOS plays */
  g.lineWidth = 4;
  g.strokeStyle = on && state.play === 'play' && main.input === 'NET' ? GLOW : OFF;
  g.setLineDash([9, 6]);
  g.lineDashOffset = -Date.now() / 60;
  g.beginPath();
  g.ellipse(1000, 41, 19, 14, 0, 0, 7);
  g.stroke();
  g.setLineDash([]);

  let volume = '     ';
  if (on) {
    const silent = main.volume === state.noSound;
    const level = silent && !state.decibels ? 0 : state.decibels ? main.volume - 80 : main.volume;
    volume = silent && state.decibels ? ' ---' : (level < 0 ? '-' : ' ') + Math.abs(level).toFixed(1).replace('.', '').padStart(3);
  }
  if (on && state.speaker && main.volume >= 100) {
    volume = '1000';
  }
  digit(volume[0], 1050, 20, 22, 64);
  digit(volume[1], 1080, 20, 36, 64);
  digit(volume[2], 1124, 20, 36, 64);
  digit(volume[3], 1176, 20, 26, 44);
  g.fillStyle = on && volume[3] !== '-' ? GLOW : OFF;
  g.fillRect(1165, 78, 6, 6);
  lamp('dB', 1176, 86, on && state.decibels, 18);
  lamp('MUTE', 1062, 124, on && main.mute && Date.now() % 1000 < 550, 24);
  lamp('PCM', 1062, 158, false);
  lamp('Z2', 1150, 158, state.plugged !== undefined && !!state.zones[1] && state.zones[1].power, 24);
  lamp('DIG.', 1062, 190, false);
  lamp('ANA.', 1150, 190, false);
  const muted = main.mute ? ', muted' : '';
  $('display').setAttribute('aria-label', on ? `Display: ${text}, volume ${main.volume}${muted}` : 'Display off, standby');
}
setInterval(draw, 100);

function show(text) {
  message = text;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { message = ''; draw(); }, 2500);
}

/* ---- Knobs: drag around, scroll, or arrow keys ---- */
function knob(element, degrees, action) {
  let turned = 0, sent = 0, last, pending = 0, timer, wheel = 0;
  const flush = () => { timer = undefined; if (pending) { send(action, pending); pending = 0; } };
  const turn = by => {
    turned += by;
    element.style.setProperty('--turn', turned + 'deg');
    const clicks = Math.trunc((turned - sent) / degrees);
    if (clicks) {
      sent += clicks * degrees;
      pending += clicks;
      timer = timer || setTimeout(flush, 60);
    }
  };
  const angle = event => {
    const box = element.getBoundingClientRect();
    return Math.atan2(event.clientY - box.top - box.height / 2, event.clientX - box.left - box.width / 2) * 180 / Math.PI;
  };
  element.addEventListener('pointerdown', event => { last = angle(event); element.setPointerCapture(event.pointerId); });
  element.addEventListener('pointermove', event => {
    if (last === undefined) { return; }
    const now = angle(event);
    turn((now - last + 540) % 360 - 180);
    last = now;
  });
  for (const name of ['pointerup', 'pointercancel']) {
    element.addEventListener(name, () => { last = undefined; });
  }
  element.addEventListener('wheel', event => {
    event.preventDefault();
    wheel += event.deltaY;
    const clicks = Math.trunc(wheel / 25);
    wheel -= clicks * 25;
    turn(-Math.max(-4, Math.min(4, clicks)) * degrees);
  }, { passive: false });
  element.addEventListener('keydown', event => {
    const direction = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
    if (direction) { event.preventDefault(); turn(direction * degrees); }
  });
}
knob($('volume'), 5, 'volume');
knob($('source'), 30, 'source');

/* ---- Buttons ---- */
document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button) {
    const { action, value, zone } = button.dataset;
    send(action, value === undefined || isNaN(value) ? value : Number(value), zone ? Number(zone) : 1);
  }
});
$('dimmer').onclick = () => {
  brightness = (brightness + 1) % 4;
  document.documentElement.style.setProperty('--dim', [1, .6, .3, 0][brightness]);
};
$('status').onclick = () => { statusPage++; message = ''; draw(); };
$('input').onchange = event => send('input', event.target.value);
$('model').onchange = event => { statusPage = 0; send('model', event.target.value); };
/* Quick Select */
/* Sound modes */
$('soundMode').onchange = event => send('soundMode', event.target.value);
/* Sleep timer */
$('sleep').append(...Array.from({ length: 12 }, (_, index) => new Option(`${(index + 1) * 10} minutes`, (index + 1) * 10)));
$('sleep').onchange = event => { send('sleep', Number(event.target.value)); event.target.blur(); };
/* Dynamic Volume */
$('dynamicVolume').onchange = event => send('dynamicVolume', event.target.value);
/* All Zone Stereo */
$('allZoneStart').onchange = event => send('allZoneStart', event.target.value);
$('plug').onclick = () => send('plug', !state.plugged);
for (const id of ['networkStandby', 'signal', 'decibels', 'limit']) {
  $(id).onchange = event => send(id, id === 'limit' ? Number(event.target.value) : !!event.target.value);
}
$('standbyInput').onchange = event => send('standbyInput', event.target.value);
$('questions').onchange = event => $('log').classList.toggle('quiet', !event.target.checked);
$('raw').onsubmit = event => { event.preventDefault(); if ($('command').value.trim()) { send('raw', $('command').value); $('command').value = ''; } };
$('model').append(...MODELS.map(model => new Option(`${model.brand} ${model.name} (${model.year})`, model.key)));

/* ---- News from the receiver ---- */
function fillInputs(select, inputs) {
  const key = JSON.stringify(inputs);
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(...inputs.map(input => new Option(`${input.name} (${input.code})`, input.code)));
  }
}

function zoneRow(zone) {
  let row = $('zone' + zone.number);
  if (!row) {
    row = document.createElement('div');
    row.id = 'zone' + zone.number;
    row.className = 'row';
    row.innerHTML = `<span>Zone ${zone.number}</span><button data-action="power" data-zone="${zone.number}">Power</button>
      <select aria-label="Input of zone ${zone.number}"></select><button data-action="volume" data-value="-1" data-zone="${zone.number}" aria-label="Volume down">&minus;</button><b></b>
      <button data-action="volume" data-value="1" data-zone="${zone.number}" aria-label="Volume up">+</button><button data-action="mute" data-zone="${zone.number}">Mute</button>`;
    row.querySelector('select').onchange = event => send('input', event.target.value, zone.number);
    $('zones').append(row);
  }
  fillInputs(row.querySelector('select'), [...state.inputs, { code: 'SOURCE', name: 'Same as main zone' }]);
  row.querySelector('select').value = zone.input;
  const [power, down, up, mute] = row.querySelectorAll('button');
  power.setAttribute('aria-pressed', zone.power);
  mute.setAttribute('aria-pressed', zone.mute);
  row.querySelector('b').textContent = zone.hasVolume ? (zone.volume === state.noSound ? '--' : zone.volume) : '';
  down.hidden = up.hidden = !zone.hasVolume;
  for (const control of [down, up, mute, row.querySelector('select')]) {
    control.disabled = !zone.power;
  }
}

function update(next) {
  const before = state;
  state = next;
  const main = next.zones[0];
  if (before && before.model === next.model) {
    if (next.notice.id !== before.notice.id) {
      show(next.notice.text);
    } else if (main.input !== before.zones[0].input || (main.power && !before.zones[0].power)) {
      message = '';
      statusPage = 0;
    }
  } else {
    message = '';
  }
  $('title').textContent = `Fake ${next.brand} ${next.name}`;
  document.title = $('title').textContent;
  $('address').textContent = next.reachable ? `Address: ${next.address}` : 'Not reachable on the network';
  $('hostname').textContent = next.reachable && next.hostname ? `Hostname: ${next.hostname}` : '';
  $('docker').textContent = next.reachable && next.dockerName ? `From Docker on this computer: ${next.dockerName}` : '';
  $('connections').textContent = `Connections: ${next.telnet} Telnet` + (next.heos ? `, ${next.heosConnections} HEOS` : '');
  $('brand').textContent = next.brand.toUpperCase();
  $('heos').textContent = next.heos ? 'HEOS' : '';
  $('quick4').textContent = next.heos ? '4 HEOS MUSIC' : '4 NETWORK';
  $('led').className = 'led ' + (main.power ? next.led : next.networkStandby ? 'red' : '');
  $('problems').replaceChildren(...next.problems.map(text => Object.assign(document.createElement('div'), { className: 'problem', textContent: text })));

  fillInputs($('input'), next.inputs);
  $('input').value = main.input;
  $('input').disabled = $('mute').disabled = !main.power;
  $('mute').setAttribute('aria-pressed', main.mute);
  document.querySelectorAll('[data-action=key]').forEach(button => { button.disabled = !main.power || !next.keys; });
  $('auxHdmi').style.display = next.name === 'AVR-X1400H' ? '' : 'none';
  $('music').style.display = next.heos ? '' : 'none';
  document.querySelectorAll('[data-action=heos]').forEach(button => { button.disabled = !main.power; button.setAttribute('aria-pressed', button.dataset.value === next.play); });
  $('zones').querySelectorAll('.row').forEach(row => { if (!next.zones.some(zone => 'zone' + zone.number === row.id)) { row.remove(); } });
  next.zones.slice(1).forEach(zoneRow);

  /* A speaker has no menu, zones or standby */
  document.body.classList.toggle('speaker', next.speaker);
  $('model').value = next.model;
  $('standbyInput').value = next.standbyInput;
  $('plug').textContent = next.plugged ? 'Pull out' : 'Plug in again';
  $('networkStandby').value = next.networkStandby ? '1' : '';
  $('signal').value = next.signal ? '1' : '';
  $('subwoofer').textContent = next.subwoofer < -12 ? 'Off' : `${next.subwoofer.toFixed(1)} dB`;
  document.querySelectorAll('[data-action=subwoofer]').forEach(button => { button.disabled = !main.power; });
  $('limit').value = next.limit || '';
  $('decibels').value = next.decibels ? '1' : '';
  /* Quick Select */
  document.querySelectorAll('[data-action=quick]').forEach(button => {
    button.disabled = !main.power || button.dataset.value > next.quick[0];
  });
  /* Sound modes */
  if ($('soundMode').options.length !== next.soundModes.length || before?.model !== next.model) {
    $('soundMode').replaceChildren(...next.soundModes.map(mode => new Option(mode, mode)));
  }
  $('soundMode').value = next.chosenMode;
  $('soundMode').disabled = !main.power;
  $('soundFormat').textContent = next.soundMode === next.chosenMode ? '' : `Reports ${next.soundMode}`;
  /* Sleep timer */
  $('sleepRow').style.display = next.sleepZones.length ? '' : 'none';
  $('sleep').disabled = !main.power;
  $('sleep').value = next.sleep[1];       /* Empty if it is not in the list, like 45 */
  $('sleepLeft').textContent = Object.entries(next.sleep).filter(([, minutes]) => minutes)
    .map(([zone, minutes]) => `${zone === '1' ? '' : `Zone ${zone}: `}${minutes} min left`).join(', ');
  /* Dynamic Volume */
  const strengths = { OFF: 'Off', LIT: 'Light', MED: 'Medium', HEV: 'Heavy', DAY: 'Day', EVE: 'Evening', NGT: 'Midnight' };
  $('dynamicVolumeRow').style.display = next.dynamicVolumes.length ? '' : 'none';
  if ($('dynamicVolume').dataset.codes !== next.dynamicVolumes.join()) {
    $('dynamicVolume').dataset.codes = next.dynamicVolumes.join();
    /* The documents of 2010 and 2011 have no command to switch it off, so then Off is only shown */
    $('dynamicVolume').replaceChildren(...Object.entries(strengths).filter(([code]) => code === 'OFF' || next.dynamicVolumes.includes(code))
      .map(([code, name]) => Object.assign(new Option(name, code), { disabled: !next.dynamicVolumes.includes(code) })));
  }
  $('dynamicVolume').value = next.dynamicVolume;
  $('dynamicVolume').disabled = !main.power;
  /* All Zone Stereo */
  if (next.allZone) { next.soundMode = 'ALL ZONE STEREO'; }
  for (const id of ['allZoneRow', 'allZoneStartRow']) { $(id).style.display = next.hasAllZone ? '' : 'none'; }
  $('allZone').setAttribute('aria-pressed', next.allZone);
  $('allZone').disabled = !main.power;
  $('allZoneStart').value = next.allZoneStart;

  const log = $('log'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  for (const line of next.log) {
    const row = document.createElement('div');
    row.className = `${line.kind} from-${line.source}`;
    row.textContent = `${line.time}  ${line.source.padEnd(7)} ${line.text}`;
    log.append(row);
  }
  while (log.childElementCount > 500) { log.firstChild.remove(); }
  if (atEnd) { log.scrollTop = log.scrollHeight; }
  draw();
}

const events = new EventSource('/events');
events.onopen = () => $('log').replaceChildren();
events.onmessage = event => update(JSON.parse(event.data));
events.onerror = () => { $('hostname').textContent = $('docker').textContent = ''; $('address').textContent = 'The script has stopped. Start it again and this page reconnects.'; };
</script>
</body>
</html>
"""


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print()
