// replayread <file.replay>: one Fortnite replay's network data as compact JSON on stdout, for Polaris's Match Review.
// Read-only. Uses FortniteReplayDecompressor (MIT, https://github.com/Shiqan/FortniteReplayDecompressor) to decrypt,
// decompress and replay the recorded network stream, then keeps what the review draws:
//  - every player: name, team, bot, placement, kills, the replay owner, when they died (world seconds), and their path
//    as [time (0.1 s), x, y (decimetres), z (metres), yaw (degrees), flags] sampled at 5 per second for the owner's team
//    and 2 per second for everyone else (flags: 1 knocked, 2 in the storm, 4 crouched, 8 skydiving or gliding);
//  - the storm: each phase's radius, next centre and radius, and when it shrinks (world seconds);
//  - the playlist and when the match started.
// Times are the game's world clock; Polaris lines them up with the replay's own event times.
using System.Text;
using System.Text.Json;
using FortniteReplayReader;
using FortniteReplayReader.Models;
using Unreal.Core.Models.Enums;

if (args.Length < 1) { Console.Error.WriteLine("usage: replayread <file.replay>"); return 2; }
try {
    var r = new ReplayReader(null, ParseMode.Full).ReadReplay(args[0]);
    var players = r.PlayerData?.ToList() ?? new List<PlayerData>();
    var owner = players.FirstOrDefault(p => p.IsReplayOwner);
    var ownerTeam = owner?.TeamIndex;
    var outPlayers = new List<object>();
    foreach (var p in players) {
        var close = p.IsReplayOwner || (ownerTeam != null && p.TeamIndex == ownerTeam);
        var step = close ? 0.2 : 0.5;
        var track = new List<double>();
        double last = double.NegativeInfinity;
        foreach (var m in p.Locations.Where(l => l.ReplicatedMovement.HasValue && l.ReplicatedMovement.Value.Location != null).OrderBy(l => l.LastUpdateTime ?? 0)) {
            var t = (double)(m.LastUpdateTime ?? 0); if (t <= 0 || t - last < step) continue;
            last = t;
            var mv = m.ReplicatedMovement.Value; var loc = mv.Location;
            int flags = (m.bIsDBNO == true ? 1 : 0) | (m.bIsInAnyStorm == true ? 2 : 0) | (m.bIsCrouched == true ? 4 : 0) | (m.bIsSkydiving == true || m.bIsSkydivingFromBus == true ? 8 : 0);
            track.Add(Math.Round(t * 10)); track.Add(Math.Round(loc.X / 10)); track.Add(Math.Round(loc.Y / 10)); track.Add(Math.Round(loc.Z / 100));
            track.Add(Math.Round(mv.Rotation?.Yaw ?? 0)); track.Add(flags);
        }
        outPlayers.Add(new {
            id = (p.EpicId ?? p.BotId ?? "").ToLowerInvariant(), name = p.PlayerName ?? p.PlayerNameCustomOverride ?? "", team = p.TeamIndex, bot = p.IsBot, owner = p.IsReplayOwner,
            placement = p.Placement, kills = p.Kills, deathTime = p.DeathTimeDouble ?? p.DeathTime, deathCause = p.DeathCause, track,
        });
    }
    var zones = (r.MapData?.SafeZones ?? new List<SafeZone>()).Select(z => new {
        radius = z.Radius, next = z.NextCenter == null ? null : new[] { Math.Round(z.NextCenter.X), Math.Round(z.NextCenter.Y) }, nextRadius = z.NextRadius,
        start = z.StartShrinkTime, finish = z.FinishShrinkTime,
    });
    var o = new { v = 1, playlist = r.GameData?.CurrentPlaylist, started = r.GameData?.UtcTimeStartedMatch, players = outPlayers, zones };
    using var stdout = Console.OpenStandardOutput();
    JsonSerializer.Serialize(stdout, o, new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull });
    return 0;
} catch (Exception e) { Console.Error.WriteLine(e.GetType().Name + ": " + e.Message.Split('\n')[0]); return 1; }
