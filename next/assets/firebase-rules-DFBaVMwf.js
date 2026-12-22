var e=`{
  "rules": {
    ".read": false,
    ".write": false,
    "rooms": {
      "$room": {
        "meta": {
          ".read": "$room.length >= 16",
          ".write": "$room.length >= 16 && newData.exists()",
          ".validate": "newData.hasChild('hostUid')",
          "hostUid": {
            ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 64 && (!data.exists() || newData.val() === data.val() || (root.child('rooms/' + $room + '/secret/claim').isString() && root.child('rooms/' + $room + '/secret/claim').val() === root.child('rooms/' + $room + '/secret/hostKey').val()))"
          },
          "mission": {
            ".validate": "newData.val() === 'lobby' || newData.val() === 'daimoku' || newData.val() === 'narabe' || newData.val() === 'funiki' || newData.val() === 'sushi' || newData.val() === 'shiage'"
          },
          "locked": { ".validate": "newData.isBoolean()" },
          "missionEndsAt": { ".validate": "newData.isNumber()" },
          "missionAt": { ".validate": "newData.isNumber()" },
          "decided": {
            ".validate": "newData.hasChildren()",
            "title": { ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 32" },
            "orientation": { ".validate": "newData.val() === 'landscape' || newData.val() === 'portrait'" },
            "$other": { ".validate": false }
          },
          "helperAliveAt": { ".validate": "newData.isNumber()" },
          "createdAt": { ".validate": "newData.isNumber()" }
        },
        "design": {
          ".read": "$room.length >= 16",
          ".write": "$room.length >= 16 && newData.exists()",
          ".validate": "newData.hasChildren()",
          "layout": { ".validate": "newData.isString() && newData.val().length <= 20000" },
          "jobs": {
            "$job": { ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 64" }
          },
          "blockScale": {
            "$block": { ".validate": "newData.isNumber() && newData.val() >= 0.5 && newData.val() <= 2" }
          },
          "stickers": {
            ".validate": "newData.hasChildren()",
            "$sticker": { ".validate": "newData.hasChildren()" }
          }
        },
        "members": {
          ".read": "$room.length >= 16",
          "$uid": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "uid": { ".validate": "newData.isString() && newData.val().length <= 64" },
            "name": { ".validate": "newData.isString() && newData.val().length <= 32" },
            "avatar": { ".validate": "newData.isString() && newData.val().length <= 32" },
            "device": { ".validate": "newData.isString() && newData.val().length <= 16" },
            "owner": { ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 64" },
            "tab": { ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 16" },
            "joinedAt": { ".validate": "newData.isNumber()" }
          }
        },
        "cursors": {
          ".read": "$room.length >= 16",
          "$uid": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "x": { ".validate": "newData.isNumber()" },
            "y": { ".validate": "newData.isNumber()" },
            "at": { ".validate": "newData.isNumber()" }
          }
        },
        "locks": {
          ".read": "$room.length >= 16",
          "$lock": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "uid": { ".validate": "newData.isString() && newData.val().length <= 64" },
            "at": { ".validate": "newData.isNumber()" }
          }
        },
        "votes": {
          ".read": "$room.length >= 16",
          "$topic": {
            ".write": "$room.length >= 16",
            "$uid": { ".validate": "newData.isString() && newData.val().length <= 32" }
          }
        },
        "likes": {
          ".read": "$room.length >= 16",
          "$target": {
            ".write": "$room.length >= 16",
            "$uid": { ".validate": "newData.isBoolean()" }
          }
        },
        "assets": {
          ".read": "$room.length >= 16",
          "$asset": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "thumb": { ".validate": "newData.isString() && newData.val().length <= 60000" },
            "label": { ".validate": "newData.isString() && newData.val().length <= 64" },
            "w": { ".validate": "newData.isNumber()" },
            "h": { ".validate": "newData.isNumber()" },
            "at": { ".validate": "newData.isNumber()" }
          }
        },
        "assetData": {
          ".read": "$room.length >= 16",
          "$asset": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "data": { ".validate": "newData.isString() && newData.val().length <= 500000" },
            "w": { ".validate": "newData.isNumber()" },
            "h": { ".validate": "newData.isNumber()" }
          }
        },
        "assetOrig": {
          ".read": "$room.length >= 16",
          "$asset": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "data": { ".validate": "newData.isString() && newData.val().length <= 4300000" },
            "w": { ".validate": "newData.isNumber()" },
            "h": { ".validate": "newData.isNumber()" }
          }
        },
        "requests": {
          ".read": "$room.length >= 16",
          "$req": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "text": { ".validate": "newData.isString() && newData.val().length <= 200" },
            "at": { ".validate": "newData.isNumber()" }
          }
        },
        "options": {
          ".read": "$room.length >= 16",
          "$req": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()"
          }
        },
        "artStyle": {
          ".read": "$room.length >= 16",
          ".write": "$room.length >= 16",
          ".validate": "newData.hasChildren()",
          "label": { ".validate": "newData.isString() && newData.val().length <= 100" },
          "sampleId": { ".validate": "newData.isString() && newData.val().length >= 1 && newData.val().length <= 32" },
          "at": { ".validate": "newData.isNumber()" }
        },
        "snapshots": {
          ".read": "$room.length >= 16",
          "$snap": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "name": { ".validate": "newData.isString() && newData.val().length <= 64" },
            "at": { ".validate": "newData.isNumber()" }
          }
        },
        "history": {
          ".read": "$room.length >= 16",
          "$entry": {
            ".write": "$room.length >= 16",
            ".validate": "newData.hasChildren()",
            "label": { ".validate": "newData.isString() && newData.val().length <= 100" },
            "at": { ".validate": "newData.isNumber()" }
          }
        },
        "sealed": {
          ".read": "$room.length >= 16",
          ".write": "$room.length >= 16",
          ".validate": "newData.hasChildren()"
        },
        "secret": {
          "hostKey": {
            ".write": "$room.length >= 16 && !data.exists() && !root.child('rooms/' + $room + '/meta').exists()",
            ".validate": "newData.isString() && newData.val().length >= 16 && newData.val().length <= 128"
          },
          "claim": {
            ".write": "$room.length >= 16",
            ".validate": "newData.isString() && newData.val().length <= 128"
          }
        }
      }
    }
  }
}
`;export{e as default};