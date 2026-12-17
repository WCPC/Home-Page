/*

CLIST API を使うためにはアカウント登録とAPIキー取得が必要です。
package.jsonと同じ階層に .env ファイルを作成して、

CLIST_API_KEY=<APIキー>
CLIST_USERNAME=<ユーザー名>

の形式でAPIキーとユーザー名を保存してください。
（APIキーを外部に漏洩しないように気を付けてください）

*/

import { readFile } from "node:fs/promises";
import type { WcpcMember, AtCoderSubmission } from "./atcoder";

type ClistEnv = {
  username: string,
  apiKey: string
};
type ClistContest = {
  "duration": number,
  "end": string,
  "event": string,
  "host": string,
  "href": string,
  "id": number,
  "start": string
};
type ClistContestResponseJSON = {
  "objects": ClistContest[]
};
type ClistAccount = {
  "handle": string,
  "id": number,
};
type ClistAccountResponseJSON = {
  "objects": ClistAccount[]
};
type ClistProblem = {
  "code_size": string,
  "exec_time": string,
  "language": string,
  "memory": string,
  "result": number,
  "submission_time": number,
  "time": string,
  "time_in_seconds": number,
  "url": string,
  "verdict": string,
  "penalty"?: number,
  "upsolving"?: ClistProblem
};
type ClistProblemDict = {
  [key: string]: {
    upsolving: ClistProblem
  } | ClistProblem
};
type ClistStatisticsData = {
  "handle": string,
  "account_id": number,
  "contest_id": number,
  "problems": ClistProblemDict
};
type ClistStatisticsResponseJSON = {
  "objects": ClistStatisticsData[]
};

const clistAPIRootUrl = "https://clist.by:443/api/v4";

/**
 * 指定したCLIST-APIのURLに認証情報付きでfetchして、取得したJSONをパースして返す関数
 * @param url fetchするURL
 * @param env CLISTのAPI用ユーザー名とAPIキーを含むObject
 * @returns パースしたJSON
 */
async function fetchClist<T>(url: string, env: ClistEnv): Promise<T> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "WCPC-Home-Page article-generator",
      "Authorization": `ApiKey ${env.username}:${env.apiKey}`
    },
  });
  if (!response.ok) throw new Error(`取得に失敗しました (${response.status}): ${url}`);
  return (await response.json()) as T;
}

/**
 * .envを読み込む関数
 * @returns CLISTの認証情報が入ったObject
 */
async function getEnvForClist()
  : Promise<ClistEnv> {
  const envObj: ClistEnv = {
    apiKey: "",
    username: ""
  };
  try {
    const data = await readFile("./.env", "utf-8");
    data.split(/\r\n|\n|\r/).forEach(e => {
      const spl = e.split('=');
      if (spl[0] == "CLIST_API_KEY") {
        envObj.apiKey = spl[1];
      } else if (spl[0] == "CLIST_USERNAME") {
        envObj.username = spl[1];
      }
    });
  } catch (err) {
    console.error("ファイルの読み込み中にエラーが発生しました", err);
  }
  return envObj;
}

/**
 * 取得したいコンテストのCLIST上でのIDを返す関数
 * @param contestId 取得したいコンテストのID（--contestで指定したもの）
 * @param env CLISTの認証情報
 * @returns コンテストのCLIST上でのID
 */
async function getClistContestId(contestId: string, env: ClistEnv): Promise<number | null> {
  console.log("コンテストIDを取得しています...");
  const contestNumber = contestId.match(/\d+$/);
  if (contestNumber !== null) {
    const response = await fetchClist<ClistContestResponseJSON>(
      `${clistAPIRootUrl}/contest/?host=atcoder.jp&event__regex=${contestNumber[0]}`, env);
    for (const contest of response.objects) {
      if (contest.href.match(contestId)) {
        return contest.id;
      }
    }
  }
  return null;
}
/**
 * WCPCメンバーのCLIST上でのIDを取得する関数
 * @param members WCPCのメンバー
 * @param env CLISTの認証情報
 * @returns メンバーのIDをエスケープした','でつなげた文字列
 */
async function getClistAccountIdString(members: WcpcMember[], env: ClistEnv
): Promise<string> {
  console.log("メンバーのアカウントIDを取得しています...");
  let memberString = "";
  for (const member of members) {
    if (memberString !== "") {
      memberString += "%2C";
    }
    memberString += member.atcoderId;
  }
  const response = await fetchClist<ClistAccountResponseJSON>(
    `${clistAPIRootUrl}/account/?resource=atcoder.jp&handle__in=${memberString}`, env);
  let accountIdString = "";
  for (const member of response.objects) {
    if (accountIdString !== "") {
      accountIdString += "%2C";
    }
    accountIdString += member.id;
  }
  return accountIdString;
}
/**
 * 順位表データを取得してAtCoderSubmission型に合うように調整して返す関数
 * @param clistContestId CLIST上でのコンテストのID
 * @param clistAccounts CLIST上でのWCPCメンバーのID
 * @param contestId コマンドラインで指定したコンテストのID
 * @param env CLISTの認証情報
 * @returns AtCoderSubmission型に直した提出結果
 */
async function getMemberSubmissions(clistContestId: number, clistAccounts: string, contestId: string, env: ClistEnv
): Promise<Map<string, AtCoderSubmission[]>> {
  console.log("順位表データを取得しています...");
  const memberSubmission: Map<string, AtCoderSubmission[]> = new Map();
  const response = await fetchClist<ClistStatisticsResponseJSON>(
    `${clistAPIRootUrl}/statistics/?with_problems=true&contest_id=${clistContestId}&account_id__in=${clistAccounts}`,
    env
  );
  for (const accountResult of response.objects) {
    const submissionArray: AtCoderSubmission[] = [];
    for (const key in accountResult.problems) {
      if ("code_size" in accountResult.problems[key]) {
        const submission: ClistProblem = accountResult.problems[key];
        const codeLength = submission.code_size.match(/^\d+/);
        const execTime = submission.exec_time.match(/^\d+/);
        if (Object.hasOwn(submission, "penalty") && submission.penalty !== undefined) {
          for (let i = 0; i < submission.penalty; i++) {
            submissionArray.push({
              id: -1,
              epoch_second: submission.submission_time - 1,
              problem_id: `${contestId}_${key.toLowerCase()}`,
              contest_id: contestId,
              user_id: accountResult.handle,
              language: submission.language,
              point: 0,
              length: (codeLength !== null ? Number(codeLength) : -1),
              result: "WA",
              execution_time: (execTime !== null ? Number(execTime) : null)
            });
          }
        }
        submissionArray.push({
          id: -1,
          epoch_second: submission.submission_time,
          problem_id: `${contestId}_${key.toLowerCase()}`,
          contest_id: contestId,
          user_id: accountResult.handle,
          language: submission.language,
          point: submission.result,
          length: (codeLength !== null ? Number(codeLength) : -1),
          result: submission.verdict,
          execution_time: (execTime !== null ? Number(execTime) : null)
        });
      }
    }
    memberSubmission.set(accountResult.handle, submissionArray);
  }
  return memberSubmission;
}

/**
 * CLISTから提出データを取得する関数
 * @param members WCPCのメンバー
 * @param contestId コンテストのID（--contestで指定したもの）
 * @returns 提出者と提出が入った配列のmap
 */
export async function getMemberSubmissionsFromClist(
  members: WcpcMember[],
  contestId: string
): Promise<Map<string, AtCoderSubmission[]>> {
  console.log("AtCoder Problemsから取得した提出が0件だったため、CLISTからの取得を行います");
  const env = await getEnvForClist();
  if (env.apiKey === "" || env.username === "") {
    console.log("認証情報が読み込めませんでした");
    return new Map();
  }

  const clistContestId = await getClistContestId(contestId, env);
  if (clistContestId === null) {
    console.log("コンテストIDの取得に失敗しました");
    return new Map();
  }

  const clistAccounts = await getClistAccountIdString(members, env);

  const memberSubmissions = await getMemberSubmissions(clistContestId, clistAccounts, contestId, env);

  console.log("取得完了");

  return memberSubmissions;
}
